import type { Db, ObjectId } from "mongodb";
import { OUT_OF_BOUNDS_MESSAGE } from "@/lib/geo/bengaluru";
import type { SubmitReportBody, SubmitResult } from "@/lib/report-api";
import { collections } from "@/server/db/collections";
import { getSettings } from "@/server/db/settings";
import type { MediaItem, ReportDoc } from "@/server/db/types";
import { enqueueJob } from "@/server/jobs/queue";
import { locate } from "@/server/location/locate";
import type { CloudinaryService } from "@/server/services/cloudinary";
import type { Geocoder } from "@/server/services/geocoder/types";
import { findDuplicate, mergeIntoReport, type Judge } from "./dedup";
import type { GateDecision, GateInput } from "./gatekeeper";
import { scrubPii } from "./pii";
import { routeReport } from "./routing";

export interface SubmitDeps {
  db: Db;
  geocoder: Geocoder;
  cloudinary: Pick<CloudinaryService, "verifyAsset" | "urls">;
  gate: (input: GateInput, minConfidence: number) => Promise<GateDecision>;
  judge: Judge;
  now?: () => Date;
  random?: () => number;
}

export interface Submitter {
  fingerprint: string;
  user_id: string | null;
}

/** Expected failures the route maps to HTTP errors (everything else is a 500). */
export class SubmitError extends Error {
  constructor(
    readonly status: 422,
    readonly code: "out_of_bounds" | "invalid_media",
    message: string,
  ) {
    super(message);
  }
}

const MEDIA_MESSAGE = "We couldn't find one of your uploads — please remove it and attach it again.";

/**
 * PRD §4 pipeline for one submission: locate → verify media → gatekeeper → dedup (merge) or
 * route + queue. Throws ClaudeUnavailableError when the AI can't be reached; the client retries
 * with the same idempotency key, so nothing half-done is ever stored.
 */
export async function submitReport(deps: SubmitDeps, body: SubmitReportBody, who: Submitter): Promise<SubmitResult> {
  const { db } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const c = collections(db);

  const replay = await replayed(db, body.idempotency_key);
  if (replay) return replay;

  // 1. Location — re-derived on the server; client coordinates are only a hint.
  const where = await locate(db, deps.geocoder, body.lng, body.lat);
  if (!where.in_bounds) throw new SubmitError(422, "out_of_bounds", OUT_OF_BOUNDS_MESSAGE);

  // 2. Media — must be our own, freshly uploaded, within limits (checked with Cloudinary, not the client).
  const verified = await Promise.all(body.media.map((m) => deps.cloudinary.verifyAsset(m.public_id, m.kind)));
  if (verified.some((v) => !v.ok)) throw new SubmitError(422, "invalid_media", MEDIA_MESSAGE);
  const { urls } = deps.cloudinary;
  const media: MediaItem[] = verified.map((v) => {
    const a = (v as Extract<typeof v, { ok: true }>).asset;
    return {
      url: urls.display(a.public_id, a.kind),
      public_id: a.public_id,
      type: a.kind,
      keyframe_url: a.kind === "video" ? urls.vision(a.public_id, a.kind) : null,
      width: a.width,
      height: a.height,
      bytes: a.bytes,
      duration: a.duration,
    };
  });

  const settings = await getSettings(db);
  const description = scrubPii(body.description);
  const base = {
    location: where.point,
    formatted_address: where.formatted_address,
    ward_id: where.ward.ward_id,
    ward_name: where.ward.ward_name,
    corporation: where.ward.corporation,
    raw_description: description,
    media,
    user_id: who.user_id,
    reporter_fingerprint: who.fingerprint,
    idempotency_key: body.idempotency_key,
    created_at: now,
    updated_at: now,
  } satisfies Partial<ReportDoc>;

  // 3. Gatekeeper.
  const decision = await deps.gate(
    {
      imageUrls: media.map((m) => urls.vision(m.public_id, m.type)),
      description,
      address: where.formatted_address,
      ward: where.ward.ward_name,
    },
    settings.min_confidence,
  );

  if (!decision.accepted) {
    const v = decision.verdict;
    const doc: ReportDoc = {
      ...base,
      status: "rejected",
      reject_reason: decision.friendly,
      reject_code: decision.code,
      issue_type: v?.issue_type ?? null,
      severity_score: v?.severity_score ?? null,
      confidence: v?.confidence ?? null,
      summary_en: v?.summary_en ?? null,
      detected_language: v?.detected_language ?? null,
      confirmation_count: 0,
      fixed_count: 0,
      x_tweet_id: null,
      x_post_text: null,
      tagged_handles: [],
      escalation_levels_sent: [],
    };
    const inserted = await insertOnce(db, doc);
    if (!inserted) return (await replayed(db, body.idempotency_key))!;
    return { outcome: "rejected", code: decision.code, message: decision.friendly };
  }

  const v = decision.verdict;
  const issue_type = decision.issue_type;

  // 4. Dedup: Mongo radius/window first, Claude only if something is nearby.
  const dup = await findDuplicate(
    db,
    { location: where.point, issue_type, summary_en: v.summary_en },
    deps.judge,
    settings.dedup_rules[issue_type],
    now,
  );
  if (dup.match) {
    const merged = await mergeIntoReport(
      db,
      dup.match._id,
      {
        fingerprint: who.fingerprint,
        user_id: who.user_id,
        note: description,
        media,
        idempotency_key: body.idempotency_key,
      },
      settings.escalation_thresholds,
      now,
    );
    if (merged.outcome !== "not_open") {
      const report = await c.reports.findOne({ _id: dup.match._id }, { projection: { confirmation_count: 1 } });
      return {
        outcome: "duplicate",
        report_id: dup.match.id,
        confirmation_count: report?.confirmation_count ?? 1,
      };
    }
    // The match closed in the meantime — fall through and file a fresh report.
  }

  // 5. New report: route, store as queued, schedule publishing with human-like jitter.
  const route = await routeReport(db, {
    issue_type,
    severity: v.severity_score,
    corporation: where.ward.corporation,
    ward_id: where.ward.ward_id,
  });
  const doc: ReportDoc = {
    ...base,
    status: "queued",
    reject_reason: null,
    reject_code: null,
    issue_type,
    severity_score: v.severity_score,
    confidence: v.confidence,
    summary_en: v.summary_en,
    detected_language: v.detected_language,
    privacy_warning: v.privacy_warning,
    confirmation_count: 1,
    fixed_count: 0,
    x_tweet_id: null,
    x_post_text: null,
    tagged_handles: route.handles,
    escalation_levels_sent: [],
  };
  const id = await insertOnce(db, doc);
  if (!id) return (await replayed(db, body.idempotency_key))!;

  const { min, max } = settings.jitter_minutes;
  const jitterMin = min + (deps.random ?? Math.random)() * Math.max(0, max - min);
  await enqueueJob(
    db,
    {
      type: "publish_report",
      payload: { report_id: id.toHexString() },
      dedupe_key: `publish:${id.toHexString()}`,
      run_after: new Date(now.getTime() + jitterMin * 60_000),
    },
    now,
  );
  return { outcome: "queued", report_id: id.toHexString(), handles: route.handles };
}

/** Insert unless a concurrent request with the same idempotency key won the race. */
async function insertOnce(db: Db, doc: ReportDoc): Promise<ObjectId | null> {
  try {
    const res = await collections(db).reports.insertOne(doc);
    return res.insertedId;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return null;
    throw err;
  }
}

/** The stored outcome of an earlier attempt with this key, if any. */
async function replayed(db: Db, key: string): Promise<SubmitResult | null> {
  const c = collections(db);
  const report = await c.reports.findOne(
    { idempotency_key: key },
    { projection: { status: 1, reject_code: 1, reject_reason: 1, tagged_handles: 1 } },
  );
  if (report) {
    if (report.status === "rejected") {
      return { outcome: "rejected", code: report.reject_code ?? "other", message: report.reject_reason ?? "" };
    }
    return { outcome: "queued", report_id: report._id.toHexString(), handles: report.tagged_handles };
  }
  const conf = await c.confirmations.findOne({ idempotency_key: key }, { projection: { report_id: 1 } });
  if (conf) {
    const target = await c.reports.findOne({ _id: conf.report_id }, { projection: { confirmation_count: 1 } });
    return {
      outcome: "duplicate",
      report_id: conf.report_id.toHexString(),
      confirmation_count: target?.confirmation_count ?? 1,
    };
  }
  return null;
}
