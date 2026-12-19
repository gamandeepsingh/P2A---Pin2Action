import type { Db } from "mongodb";
import { collections } from "./collections";

/** Idempotent — safe to run on every deploy / seed. */
export async function ensureIndexes(db: Db) {
  const c = collections(db);
  await Promise.all([
    c.wards.createIndex({ geometry: "2dsphere" }, { name: "geometry_2dsphere" }),
    c.wards.createIndex({ corporation: 1, ward_no: 1 }, { unique: true, name: "corp_ward_no_unique" }),
    c.corporations.createIndex({ geometry: "2dsphere" }, { name: "geometry_2dsphere" }),

    c.authorities.createIndex({ handle: 1 }, { unique: true, name: "handle_unique" }),
    c.authorities.createIndex({ is_active: 1, tier: 1, scope_type: 1, scope_id: 1 }, { name: "routing" }),

    c.reports.createIndex({ location: "2dsphere" }, { name: "location_2dsphere" }),
    c.reports.createIndex({ issue_type: 1, status: 1, created_at: -1 }, { name: "dedup_filter" }),
    c.reports.createIndex({ status: 1, created_at: -1 }, { name: "status_created" }),
    c.reports.createIndex({ user_id: 1, created_at: -1 }, { name: "my_reports", sparse: true }),
    c.reports.createIndex({ corporation: 1, ward_id: 1, status: 1 }, { name: "leaderboard" }),
    c.reports.createIndex(
      { idempotency_key: 1 },
      { unique: true, name: "idempotency_unique", partialFilterExpression: { idempotency_key: { $type: "string" } } },
    ),

    // One confirmation of each kind per reporter per report — blocks spam upvoting (PRD §6).
    c.confirmations.createIndex(
      { report_id: 1, kind: 1, reporter_fingerprint: 1 },
      { unique: true, name: "one_vote_per_reporter" },
    ),
    c.confirmations.createIndex(
      { idempotency_key: 1 },
      { unique: true, name: "idempotency_unique", partialFilterExpression: { idempotency_key: { $type: "string" } } },
    ),

    c.jobs.createIndex({ dedupe_key: 1 }, { unique: true, name: "dedupe_key_unique" }),
    c.jobs.createIndex({ status: 1, run_after: 1 }, { name: "due_jobs" }),

    c.rateLimits.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0, name: "ttl" }),
    c.auditLog.createIndex({ created_at: -1 }, { name: "recent" }),
  ]);
}
