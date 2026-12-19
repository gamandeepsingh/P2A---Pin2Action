import type { Db } from "mongodb";
import { collections } from "@/server/db/collections";
import type { CloudinaryService } from "@/server/services/cloudinary";

export const PURGE_AFTER_DAYS = 7;
const BATCH = 20;

/**
 * PRD §7: delete Cloudinary media of auto-rejected reports after 7 days. Accepted reports are never
 * touched. A report is marked purged only when every asset is gone, so failures retry next run.
 */
export async function purgeRejectedMedia(
  db: Db,
  cloud: Pick<CloudinaryService, "destroy">,
  now = new Date(),
): Promise<{ reports: number; assets: number; failed: number }> {
  const c = collections(db);
  const cutoff = new Date(now.getTime() - PURGE_AFTER_DAYS * 86_400_000);
  const due = await c.reports
    .find(
      { status: "rejected", created_at: { $lt: cutoff }, media_purged_at: { $exists: false } },
      { projection: { media: 1 } },
    )
    .limit(BATCH)
    .toArray();

  let assets = 0;
  let failed = 0;
  let reports = 0;
  for (const r of due) {
    const results = await Promise.all(r.media.map((m) => cloud.destroy(m.public_id, m.type)));
    assets += results.filter(Boolean).length;
    failed += results.filter((ok) => !ok).length;
    if (results.every(Boolean)) {
      await c.reports.updateOne(
        { _id: r._id, status: "rejected" },
        { $set: { media: [], media_purged_at: now, updated_at: now } },
      );
      reports++;
    }
  }
  return { reports, assets, failed };
}
