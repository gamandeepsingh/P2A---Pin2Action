import type { Db, WithId } from "mongodb";
import { collections } from "@/server/db/collections";
import type { JobDoc } from "@/server/db/types";

export const LEASE_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;

export type JobOutcome =
  | { kind: "done"; note?: string }
  /** Not a failure — e.g. quiet hours or the daily cap. Doesn't use up an attempt. */
  | { kind: "deferred"; until: Date; note: string }
  | { kind: "retry"; error: string; after?: Date }
  | { kind: "dead"; error: string };

export type JobHandler = (job: WithId<JobDoc>, now: Date) => Promise<JobOutcome>;

/**
 * Atomically lease the next due job. A job whose lease expired (worker crashed) is claimable
 * again; two workers can never hold the same job, so a report is never posted twice concurrently.
 */
export async function claimJob(db: Db, workerId: string, now = new Date()): Promise<WithId<JobDoc> | null> {
  return collections(db).jobs.findOneAndUpdate(
    {
      $or: [
        { status: "pending", run_after: { $lte: now } },
        { status: "running", locked_until: { $lt: now } },
      ],
    },
    {
      $set: {
        status: "running",
        locked_by: workerId,
        locked_until: new Date(now.getTime() + LEASE_MS),
        updated_at: now,
      },
      $inc: { attempts: 1 },
    },
    { sort: { run_after: 1 }, returnDocument: "after" },
  );
}

export function backoffMs(attempt: number, random = Math.random): number {
  const base = Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.8 + random() * 0.4));
}

/** Record the outcome — only if we still hold the lease. */
export async function settleJob(db: Db, job: WithId<JobDoc>, workerId: string, outcome: JobOutcome, now = new Date()) {
  const mine = { _id: job._id, locked_by: workerId, status: "running" as const };
  const free = { locked_by: null, locked_until: null, updated_at: now };
  const jobs = collections(db).jobs;

  switch (outcome.kind) {
    case "done":
      return jobs.updateOne(mine, { $set: { ...free, status: "done", last_error: outcome.note ?? null } });
    case "deferred":
      return jobs.updateOne(mine, {
        $set: { ...free, status: "pending", run_after: outcome.until, last_error: outcome.note },
        $inc: { attempts: -1 },
      });
    case "retry": {
      const exhausted = job.attempts >= job.max_attempts;
      return jobs.updateOne(mine, {
        $set: {
          ...free,
          status: exhausted ? "dead" : "pending",
          run_after: outcome.after ?? new Date(now.getTime() + backoffMs(job.attempts)),
          last_error: outcome.error,
        },
      });
    }
    case "dead":
      return jobs.updateOne(mine, { $set: { ...free, status: "dead", last_error: outcome.error } });
  }
}

export interface ProcessSummary {
  processed: number;
  outcomes: { id: string; type: string; outcome: JobOutcome["kind"]; note?: string }[];
}

/** Drain due jobs until `maxJobs` or the time budget runs out (serverless-friendly). */
export async function processJobs(
  db: Db,
  handlers: Partial<Record<JobDoc["type"], JobHandler>>,
  opts: { workerId: string; maxJobs?: number; budgetMs?: number; clock?: () => Date },
): Promise<ProcessSummary> {
  const clock = opts.clock ?? (() => new Date());
  const started = Date.now();
  const summary: ProcessSummary = { processed: 0, outcomes: [] };

  while (summary.processed < (opts.maxJobs ?? 5) && Date.now() - started < (opts.budgetMs ?? 45_000)) {
    const job = await claimJob(db, opts.workerId, clock());
    if (!job) break;
    const handler = handlers[job.type];
    let outcome: JobOutcome;
    try {
      outcome = handler ? await handler(job, clock()) : { kind: "dead", error: `no handler for ${job.type}` };
    } catch (err) {
      outcome = { kind: "retry", error: err instanceof Error ? err.message : String(err) };
    }
    await settleJob(db, job, opts.workerId, outcome, clock());
    summary.processed++;
    summary.outcomes.push({
      id: job._id.toHexString(),
      type: job.type,
      outcome: outcome.kind,
      note: "note" in outcome ? outcome.note : "error" in outcome ? outcome.error : undefined,
    });
  }
  return summary;
}
