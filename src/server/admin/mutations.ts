import { ObjectId, type Db } from "mongodb";
import { z } from "zod";
import { ISSUE_TYPES, isIssueType } from "@/lib/issue-types";
import { collections } from "@/server/db/collections";
import { getSettings } from "@/server/db/settings";
import { enqueueJob } from "@/server/jobs/queue";
import { routeReport } from "@/server/pipeline/routing";

export class AdminInputError extends Error {}

async function audit(db: Db, actor: string, action: string, target: string, details?: Record<string, unknown>) {
  await collections(db).auditLog.insertOne({ actor, action, target, details, created_at: new Date() });
}

const oid = (id: string) => {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw new AdminInputError("Invalid id");
  return new ObjectId(id);
};

/** Override an auto-reject: route it and queue it for posting like any accepted report. */
export async function requeueRejected(db: Db, actor: string, reportId: string, now = new Date()) {
  const c = collections(db);
  const _id = oid(reportId);
  const r = await c.reports.findOne({ _id, status: "rejected" });
  if (!r) throw new AdminInputError("Report is not rejected");
  if (r.media_purged_at) throw new AdminInputError("Media was already purged; can't re-queue");
  const issue_type = r.issue_type && isIssueType(r.issue_type) ? r.issue_type : "other";
  const route = await routeReport(db, {
    issue_type,
    severity: r.severity_score ?? 3,
    corporation: r.corporation,
    ward_id: r.ward_id,
  });
  await c.reports.updateOne(
    { _id, status: "rejected" },
    {
      $set: {
        status: "queued",
        issue_type,
        tagged_handles: route.handles,
        reject_reason: null,
        reject_code: null,
        confirmation_count: Math.max(1, r.confirmation_count),
        summary_en: r.summary_en ?? r.raw_description.slice(0, 200),
        updated_at: now,
      },
    },
  );
  await enqueueJob(
    db,
    { type: "publish_report", payload: { report_id: reportId }, dedupe_key: `publish:${reportId}` },
    now,
  );
  await audit(db, actor, "report.requeue", reportId, { previous_code: r.reject_code, handles: route.handles });
}

export async function retryJob(db: Db, actor: string, jobId: string, now = new Date()) {
  const res = await collections(db).jobs.updateOne(
    { _id: oid(jobId), status: { $in: ["dead", "failed", "pending"] } },
    { $set: { status: "pending", run_after: now, attempts: 0, locked_until: null, locked_by: null, updated_at: now } },
  );
  if (!res.matchedCount) throw new AdminInputError("Job can't be retried");
  await audit(db, actor, "job.retry", jobId);
}

export async function cancelJob(db: Db, actor: string, jobId: string, now = new Date()) {
  const res = await collections(db).jobs.updateOne(
    { _id: oid(jobId), status: { $in: ["pending", "dead", "failed"] } },
    { $set: { status: "cancelled", updated_at: now } },
  );
  if (!res.matchedCount) throw new AdminInputError("Job can't be cancelled");
  await audit(db, actor, "job.cancel", jobId);
}

const handle = z
  .string()
  .trim()
  .regex(/^@[A-Za-z0-9_]{1,15}$/, "Handles look like @Name (max 15 characters)");
const issueTypes = z
  .string()
  .transform((s) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(ISSUE_TYPES)).min(1, "Pick at least one issue type"));

export const AuthorityFormSchema = z.object({
  handle,
  name: z.string().trim().min(1).max(120),
  scope_type: z.enum(["ward", "corporation", "city", "state"]),
  scope_id: z.string().trim().min(1).max(40),
  department: z.string().trim().min(1).max(40),
  tier: z.coerce.number().int().min(1).max(3),
  priority: z.coerce.number().int().min(0).max(999),
  issue_types: issueTypes,
  is_active: z.preprocess((v) => v === "on" || v === true || v === "true", z.boolean()),
  verified: z.preprocess((v) => v === "on" || v === true || v === "true", z.boolean()),
  notes: z.string().trim().max(500).optional().default(""),
});

export async function upsertAuthority(db: Db, actor: string, input: Record<string, unknown>, now = new Date()) {
  const parsed = AuthorityFormSchema.safeParse(input);
  if (!parsed.success) throw new AdminInputError(parsed.error.issues[0]?.message ?? "Invalid authority");
  const a = parsed.data;
  const before = await collections(db).authorities.findOne({ handle: a.handle });
  await collections(db).authorities.updateOne(
    { handle: a.handle },
    { $set: { ...a, tier: a.tier as 1 | 2 | 3, updated_at: now } },
    { upsert: true },
  );
  const changed = before
    ? Object.fromEntries(
        Object.entries(a).filter(
          ([k, v]) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify(v),
        ),
      )
    : a;
  await audit(db, actor, before ? "authority.update" : "authority.create", a.handle, { changed });
}

const rule = z.object({
  radiusM: z.coerce.number().int().min(10).max(2000),
  windowDays: z.coerce.number().int().min(1).max(90),
});
export const SettingsFormSchema = z
  .object({
    daily_post_cap: z.coerce.number().int().min(0).max(100),
    min_confidence: z.coerce.number().min(0.3).max(0.99),
    quiet_start: z.coerce.number().int().min(0).max(23),
    quiet_end: z.coerce.number().int().min(0).max(23),
    jitter_min: z.coerce.number().int().min(0).max(240),
    jitter_max: z.coerce.number().int().min(0).max(240),
    escalation_thresholds: z
      .string()
      .transform((s) =>
        [
          ...new Set(
            s
              .split(",")
              .filter((x) => x.trim() !== "")
              .map((x) => Number(x.trim())),
          ),
        ].sort((a, b) => a - b),
      )
      .pipe(z.array(z.number().int().min(2).max(1000)).min(1)),
    fixed_votes_to_resolve: z.coerce.number().int().min(1).max(50),
    dedup_rules: z.partialRecord(z.enum(ISSUE_TYPES), rule).optional(),
  })
  .refine((s) => s.jitter_min <= s.jitter_max, "Jitter min must be ≤ max");

export async function updateSettings(db: Db, actor: string, input: unknown, now = new Date()) {
  const parsed = SettingsFormSchema.safeParse(input);
  if (!parsed.success) throw new AdminInputError(parsed.error.issues[0]?.message ?? "Invalid settings");
  const s = parsed.data;
  const before = await getSettings(db);
  const next = {
    daily_post_cap: s.daily_post_cap,
    min_confidence: s.min_confidence,
    quiet_hours_ist: { start: s.quiet_start, end: s.quiet_end },
    jitter_minutes: { min: s.jitter_min, max: s.jitter_max },
    escalation_thresholds: s.escalation_thresholds,
    fixed_votes_to_resolve: s.fixed_votes_to_resolve,
    ...(s.dedup_rules ? { dedup_rules: s.dedup_rules } : {}),
  };
  await collections(db).settings.updateOne(
    { _id: "global" },
    { $set: { ...next, updated_at: now }, $setOnInsert: { _id: "global" as const } },
    { upsert: true },
  );
  await audit(db, actor, "settings.update", "global", {
    before: { daily_post_cap: before.daily_post_cap, min_confidence: before.min_confidence },
    after: next,
  });
}

export async function setReportStatus(
  db: Db,
  actor: string,
  reportId: string,
  status: "resolved" | "rejected",
  now = new Date(),
) {
  const _id = oid(reportId);
  const set =
    status === "resolved"
      ? { status, resolved_at: now, updated_at: now }
      : { status, reject_code: "other", reject_reason: "Removed by a moderator.", updated_at: now };
  const res = await collections(db).reports.updateOne({ _id, status: { $ne: status } }, { $set: set });
  if (!res.matchedCount) throw new AdminInputError("Report not found or already in that state");
  if (status === "rejected") {
    // Don't post something a moderator removed.
    await collections(db).jobs.updateMany(
      { "payload.report_id": reportId, status: "pending" },
      { $set: { status: "cancelled", updated_at: now } },
    );
  }
  await audit(db, actor, `report.${status}`, reportId);
}
