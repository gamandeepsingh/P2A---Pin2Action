import type { Db } from "mongodb";
import { collections } from "@/server/db/collections";
import { getSettings } from "@/server/db/settings";

const LIMIT = 50;

export async function rejectedReports(db: Db) {
  return collections(db)
    .reports.find({ status: "rejected" })
    .sort({ created_at: -1 })
    .limit(LIMIT)
    .project<{
      _id: import("mongodb").ObjectId;
      reject_code?: string | null;
      reject_reason: string | null;
      summary_en: string | null;
      raw_description: string;
      formatted_address: string | null;
      ward_name: string | null;
      media: { url: string; type: string }[];
      confidence: number | null;
      created_at: Date;
      media_purged_at?: Date;
    }>({ reporter_fingerprint: 0, idempotency_key: 0 })
    .toArray();
}

export async function recentMerges(db: Db) {
  return collections(db)
    .confirmations.aggregate<{
      _id: import("mongodb").ObjectId;
      report_id: import("mongodb").ObjectId;
      note: string | null;
      created_at: Date;
      report: { summary_en: string | null; confirmation_count: number; ward_name: string | null; status: string }[];
    }>([
      { $match: { kind: "duplicate" } },
      { $sort: { created_at: -1 } },
      { $limit: LIMIT },
      {
        $lookup: {
          from: "reports",
          localField: "report_id",
          foreignField: "_id",
          as: "report",
          pipeline: [{ $project: { summary_en: 1, confirmation_count: 1, ward_name: 1, status: 1 } }],
        },
      },
      { $project: { report_id: 1, note: 1, created_at: 1, report: 1 } },
    ])
    .toArray();
}

export async function jobQueue(db: Db) {
  return collections(db)
    .jobs.find({ status: { $in: ["pending", "running", "failed", "dead"] } })
    .sort({ status: 1, run_after: 1 })
    .limit(100)
    .toArray();
}

export async function recentPosts(db: Db) {
  return collections(db)
    .reports.find({ x_post_text: { $type: "string" } })
    .sort({ published_at: -1 })
    .limit(LIMIT)
    .project<{
      _id: import("mongodb").ObjectId;
      x_post_text: string;
      x_tweet_id: string | null;
      x_dry_run?: boolean;
      status: string;
      published_at?: Date | null;
      escalation_replies?: { level: number; text: string; dry_run: boolean }[];
    }>({ x_post_text: 1, x_tweet_id: 1, x_dry_run: 1, status: 1, published_at: 1, escalation_replies: 1 })
    .toArray();
}

export async function allAuthorities(db: Db) {
  // Unverified first: those are the ones flagged for manual checking.
  return collections(db).authorities.find().sort({ verified: 1, tier: 1, priority: 1, handle: 1 }).toArray();
}

export async function openReports(db: Db) {
  return collections(db)
    .reports.find({ status: { $in: ["queued", "published", "escalated"] } })
    .sort({ confirmation_count: -1, created_at: -1 })
    .limit(LIMIT)
    .project<{
      _id: import("mongodb").ObjectId;
      status: string;
      issue_type: string | null;
      summary_en: string | null;
      ward_name: string | null;
      confirmation_count: number;
      fixed_count: number;
      created_at: Date;
    }>({ status: 1, issue_type: 1, summary_en: 1, ward_name: 1, confirmation_count: 1, fixed_count: 1, created_at: 1 })
    .toArray();
}

export async function auditTrail(db: Db) {
  return collections(db).auditLog.find().sort({ created_at: -1 }).limit(LIMIT).toArray();
}

export { getSettings };
