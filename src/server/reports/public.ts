import { ObjectId, type Db } from "mongodb";
import type { IssueType } from "@/lib/issue-types";
import { collections } from "@/server/db/collections";
import type { ReportDoc, ReportStatus } from "@/server/db/types";

/** Everything a public page may show — no fingerprints, user ids or raw citizen text. */
export interface PublicReport {
  id: string;
  status: Exclude<ReportStatus, "rejected">;
  issue_type: IssueType | null;
  severity_score: number | null;
  summary_en: string | null;
  formatted_address: string | null;
  ward_name: string | null;
  corporation: string | null;
  location: [number, number];
  media: { url: string; type: "image" | "video"; thumb: string | null }[];
  confirmation_count: number;
  fixed_count: number;
  tagged_handles: string[];
  x_tweet_id: string | null;
  created_at: string;
  published_at: string | null;
  resolved_at: string | null;
}

export interface OwnReport {
  id: string;
  status: ReportStatus;
  issue_type: IssueType | null;
  summary_en: string | null;
  formatted_address: string | null;
  reject_reason: string | null;
  confirmation_count: number;
  created_at: string;
}

export const parseId = (id: string) => (ObjectId.isValid(id) && /^[0-9a-f]{24}$/i.test(id) ? new ObjectId(id) : null);

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toPublic(r: ReportDoc & { _id: ObjectId }): PublicReport | null {
  if (r.status === "rejected") return null;
  return {
    id: r._id.toHexString(),
    status: r.status,
    issue_type: r.issue_type,
    severity_score: r.severity_score,
    summary_en: r.summary_en,
    formatted_address: r.formatted_address,
    ward_name: r.ward_name,
    corporation: r.corporation,
    location: r.location.coordinates,
    // Faces are pixelated in public views when the AI flagged a privacy concern.
    // Video faces can't be pixelated reliably, so a flagged video is shown as its pixelated keyframe.
    media: r.media.map((m) =>
      !r.privacy_warning
        ? { url: m.url, type: m.type, thumb: m.keyframe_url ?? null }
        : m.type === "image"
          ? { url: privacySafe(m.url), type: "image" as const, thumb: null }
          : { url: privacySafe(m.keyframe_url ?? m.url), type: "image" as const, thumb: null },
    ),
    confirmation_count: r.confirmation_count,
    fixed_count: r.fixed_count,
    tagged_handles: r.tagged_handles,
    x_tweet_id: r.x_tweet_id,
    created_at: r.created_at.toISOString(),
    published_at: iso(r.published_at),
    resolved_at: iso(r.resolved_at),
  };
}

/** Insert Cloudinary's face pixelation into an existing delivery URL. */
export function privacySafe(url: string) {
  return url.replace(/\/(image|video)\/upload\//, "/$1/upload/e_pixelate_faces:16/");
}

export async function getPublicReport(db: Db, id: string): Promise<PublicReport | null> {
  const _id = parseId(id);
  if (!_id) return null;
  const r = await collections(db).reports.findOne({ _id });
  return r ? toPublic(r) : null;
}

export async function listOwnReports(db: Db, userId: string, limit = 50): Promise<OwnReport[]> {
  const rows = await collections(db)
    .reports.find({ user_id: userId })
    .sort({ created_at: -1 })
    .limit(limit)
    .project<ReportDoc & { _id: ObjectId }>({ reporter_fingerprint: 0, idempotency_key: 0 })
    .toArray();
  return rows.map((r) => ({
    id: r._id.toHexString(),
    status: r.status,
    issue_type: r.issue_type,
    summary_en: r.summary_en,
    formatted_address: r.formatted_address,
    reject_reason: r.reject_reason,
    confirmation_count: r.confirmation_count,
    created_at: r.created_at.toISOString(),
  }));
}
