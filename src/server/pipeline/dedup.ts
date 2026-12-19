import type { Db, ObjectId } from "mongodb";
import type { GeoPoint } from "@/lib/geo/bengaluru";
import { DEDUP_RULES, type DedupRule, type IssueType } from "@/lib/issue-types";
import { collections } from "@/server/db/collections";
import type { MediaItem, ReportStatus } from "@/server/db/types";
import { enqueueJob } from "@/server/jobs/queue";
import { MAX_DEDUP_CANDIDATES, type DedupVerdict } from "./dedup-judge";
import type { DedupCandidate } from "./prompts/dedup";

/** Reports a new complaint can merge into. */
export const OPEN_STATUSES: ReportStatus[] = ["queued", "published", "escalated"];
/** Keep a report's gallery bounded however many people confirm it. */
export const MAX_GALLERY = 20;
const DAY_MS = 86_400_000;

export interface NearbyCandidate extends DedupCandidate {
  _id: ObjectId;
}

/** Stage 1 — open reports of the same category within the category's radius and time window. */
export async function findNearbyCandidates(
  db: Db,
  q: { location: GeoPoint; issue_type: IssueType; excludeId?: ObjectId },
  rule: DedupRule = DEDUP_RULES[q.issue_type],
  now = new Date(),
): Promise<NearbyCandidate[]> {
  const rows = await collections(db)
    .reports.aggregate<{
      _id: ObjectId;
      summary_en: string | null;
      raw_description: string;
      created_at: Date;
      distance_m: number;
    }>([
      {
        $geoNear: {
          near: q.location,
          key: "location",
          spherical: true,
          distanceField: "distance_m",
          maxDistance: rule.radiusM,
          query: {
            issue_type: q.issue_type,
            status: { $in: OPEN_STATUSES },
            created_at: { $gte: new Date(now.getTime() - rule.windowDays * DAY_MS) },
            ...(q.excludeId ? { _id: { $ne: q.excludeId } } : {}),
          },
        },
      },
      { $limit: MAX_DEDUP_CANDIDATES },
      { $project: { summary_en: 1, raw_description: 1, created_at: 1, distance_m: 1 } },
    ])
    .toArray();

  return rows.map((r) => ({
    _id: r._id,
    id: r._id.toHexString(),
    summary_en: r.summary_en ?? r.raw_description.slice(0, 300),
    distance_m: Math.round(r.distance_m),
    age_days: Math.floor((now.getTime() - r.created_at.getTime()) / DAY_MS),
  }));
}

export type Judge = (summary: string, candidates: DedupCandidate[]) => Promise<DedupVerdict>;

/** Stage 1 + Stage 2: Claude is only asked when MongoDB found something nearby. */
export async function findDuplicate(
  db: Db,
  q: { location: GeoPoint; issue_type: IssueType; summary_en: string; excludeId?: ObjectId },
  judge: Judge,
  rule?: DedupRule,
  now = new Date(),
): Promise<{ match: NearbyCandidate | null; candidates: number; verdict: DedupVerdict | null }> {
  const candidates = await findNearbyCandidates(db, q, rule, now);
  if (candidates.length === 0) return { match: null, candidates: 0, verdict: null };
  const verdict = await judge(q.summary_en, candidates);
  const match = verdict.is_duplicate ? (candidates.find((c) => c.id === verdict.matched_report_id) ?? null) : null;
  return { match, candidates: candidates.length, verdict };
}

export interface MergeInput {
  fingerprint: string;
  user_id: string | null;
  note?: string | null;
  media?: MediaItem[];
  idempotency_key?: string;
}

export type MergeResult =
  | { outcome: "merged"; confirmation_count: number; escalation_level: number | null }
  | { outcome: "already_confirmed" }
  | { outcome: "not_open" };

/**
 * Merge a duplicate into an open report: one confirmation per fingerprint (unique index),
 * atomic count bump, media appended, and a single Tier 3 escalation job exactly at each threshold.
 */
export async function mergeIntoReport(
  db: Db,
  reportId: ObjectId,
  input: MergeInput,
  thresholds: number[],
  now = new Date(),
): Promise<MergeResult> {
  const c = collections(db);
  const target = await c.reports.findOne(
    { _id: reportId, status: { $in: OPEN_STATUSES } },
    { projection: { reporter_fingerprint: 1 } },
  );
  if (!target) return { outcome: "not_open" };
  // The original reporter's own report already counts them once.
  if (target.reporter_fingerprint === input.fingerprint) return { outcome: "already_confirmed" };

  try {
    await c.confirmations.insertOne({
      report_id: reportId,
      kind: "duplicate",
      reporter_fingerprint: input.fingerprint,
      user_id: input.user_id,
      note: input.note ?? null,
      media_url: input.media?.[0]?.url ?? null,
      ...(input.idempotency_key ? { idempotency_key: input.idempotency_key } : {}),
      created_at: now,
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return { outcome: "already_confirmed" };
    throw err;
  }

  const updated = await c.reports.findOneAndUpdate(
    { _id: reportId, status: { $in: OPEN_STATUSES } },
    {
      $inc: { confirmation_count: 1 },
      $push: { media: { $each: input.media ?? [], $slice: MAX_GALLERY } },
      $set: { updated_at: now },
    },
    { returnDocument: "after", projection: { confirmation_count: 1 } },
  );
  if (!updated) {
    // Resolved/rejected between the read and the write — undo the vote.
    await c.confirmations.deleteOne({
      report_id: reportId,
      kind: "duplicate",
      reporter_fingerprint: input.fingerprint,
    });
    return { outcome: "not_open" };
  }

  // $inc is atomic, so exactly one merge observes each threshold value.
  const count = updated.confirmation_count;
  let escalation_level: number | null = null;
  if (thresholds.includes(count)) {
    const { enqueued } = await enqueueJob(
      db,
      {
        type: "escalation_reply",
        payload: { report_id: reportId.toHexString(), level: count },
        dedupe_key: `escalation:${reportId.toHexString()}:${count}`,
      },
      now,
    );
    if (enqueued) {
      escalation_level = count;
      await c.reports.updateOne({ _id: reportId }, { $addToSet: { escalation_levels_sent: count } });
    }
  }
  return { outcome: "merged", confirmation_count: count, escalation_level };
}
