import type { Db } from "mongodb";
import { collections } from "@/server/db/collections";
import type { JobType } from "@/server/db/types";

export interface EnqueueInput {
  type: JobType;
  payload: Record<string, unknown>;
  /** Same key ⇒ same logical job; a second enqueue is a no-op. */
  dedupe_key: string;
  run_after?: Date;
  max_attempts?: number;
}

/** Idempotent enqueue backed by the unique `dedupe_key` index. */
export async function enqueueJob(db: Db, job: EnqueueInput, now = new Date()): Promise<{ enqueued: boolean }> {
  try {
    await collections(db).jobs.insertOne({
      type: job.type,
      status: "pending",
      payload: job.payload,
      dedupe_key: job.dedupe_key,
      run_after: job.run_after ?? now,
      attempts: 0,
      max_attempts: job.max_attempts ?? 5,
      last_error: null,
      locked_until: null,
      locked_by: null,
      created_at: now,
      updated_at: now,
    });
    return { enqueued: true };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return { enqueued: false };
    throw err;
  }
}
