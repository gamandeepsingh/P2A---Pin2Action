import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { vi } from "vitest";
import type { SubmitReportBody } from "@/lib/report-api";
import { cloudinaryUrls } from "@/server/services/cloudinary/urls";
import { decide, type GateVerdict } from "@/server/pipeline/gatekeeper";
import type { Judge } from "@/server/pipeline/dedup";
import type { SubmitDeps } from "@/server/pipeline/submit";
import { fakeGeocoder } from "./fake-geocoder";

export const verdict = (over: Partial<GateVerdict> = {}): GateVerdict => ({
  is_valid_civic_issue: true,
  is_spam_or_nsfw: false,
  is_defamatory_or_personal_attack: false,
  reject_code: null,
  reject_reason: null,
  detected_language: "en",
  issue_type: "pothole",
  severity_score: 3,
  summary_en: "Deep pothole in the left lane next to the metro pillar on MG Road.",
  privacy_warning: false,
  confidence: 0.92,
  ...over,
});

export const assetId = () => `p2a/reports/2026-12/${randomUUID()}`;

export function body(over: Partial<SubmitReportBody> = {}): SubmitReportBody {
  return {
    idempotency_key: randomUUID(),
    lng: 77.6065,
    lat: 12.9755,
    media: [{ public_id: assetId(), kind: "image" }],
    description: "Huge pothole near the metro pillar, bikes keep swerving",
    ...over,
  };
}

export function fakeDeps(db: Db, opts: { verdict?: GateVerdict; judge?: Judge } = {}) {
  const gate = vi.fn<SubmitDeps["gate"]>(async (_input, min) => decide(opts.verdict ?? verdict(), min));
  const judge = vi.fn<Judge>(
    opts.judge ?? (async (_s, cands) => ({ is_duplicate: true, matched_report_id: cands[0].id, reason: "same spot" })),
  );
  const verifyAsset = vi.fn<SubmitDeps["cloudinary"]["verifyAsset"]>(async (public_id, kind) => ({
    ok: true,
    asset: { public_id, kind, bytes: 120_000, format: kind === "image" ? "jpg" : "mp4", width: 1200, height: 900 },
  }));
  const deps: SubmitDeps = {
    db,
    geocoder: fakeGeocoder(),
    cloudinary: { urls: cloudinaryUrls("demo"), verifyAsset },
    gate,
    judge,
    random: () => 0.5,
  };
  return { deps, gate, judge, verifyAsset };
}
