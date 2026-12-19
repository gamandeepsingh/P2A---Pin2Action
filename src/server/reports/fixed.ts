import type { Db, ObjectId } from "mongodb";
import { collections } from "@/server/db/collections";
import { OPEN_STATUSES } from "@/server/pipeline/dedup";

export type FixedVoteResult =
  | { outcome: "counted"; fixed_count: number; resolved: boolean }
  | { outcome: "already_voted"; fixed_count: number; resolved: boolean }
  | { outcome: "not_open" };

/**
 * Citizen "It's fixed" vote (agreed decision 8). One vote per fingerprint; the report is marked
 * resolved once `threshold` different people say so.
 */
export async function voteFixed(
  db: Db,
  reportId: ObjectId,
  who: { fingerprint: string; user_id: string | null },
  threshold: number,
  now = new Date(),
): Promise<FixedVoteResult> {
  const c = collections(db);
  const current = await c.reports.findOne({ _id: reportId }, { projection: { status: 1, fixed_count: 1 } });
  if (!current || current.status === "rejected") return { outcome: "not_open" };
  if (current.status === "resolved")
    return { outcome: "already_voted", fixed_count: current.fixed_count, resolved: true };

  try {
    await c.confirmations.insertOne({
      report_id: reportId,
      kind: "fixed",
      reporter_fingerprint: who.fingerprint,
      user_id: who.user_id,
      note: null,
      media_url: null,
      created_at: now,
    });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    return { outcome: "already_voted", fixed_count: current.fixed_count, resolved: false };
  }

  const updated = await c.reports.findOneAndUpdate(
    { _id: reportId },
    { $inc: { fixed_count: 1 }, $set: { updated_at: now } },
    { returnDocument: "after", projection: { fixed_count: 1 } },
  );
  const fixed_count = updated?.fixed_count ?? current.fixed_count + 1;
  let resolved = false;
  if (fixed_count >= threshold) {
    // Only the vote that crosses the line flips the status; later ones find it already resolved.
    await c.reports.updateOne(
      { _id: reportId, status: { $in: OPEN_STATUSES } },
      { $set: { status: "resolved", resolved_at: now, updated_at: now } },
    );
    resolved = true;
  }
  return { outcome: "counted", fixed_count, resolved };
}
