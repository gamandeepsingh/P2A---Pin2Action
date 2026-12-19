import { ObjectId, type Db, type Filter } from "mongodb";
import { MAP_PAGE_SIZE, type LeaderboardRow, type MapQuery, type MapStatus, type PinCollection } from "@/lib/map-api";
import { collections } from "@/server/db/collections";
import type { ReportDoc, ReportStatus } from "@/server/db/types";

const STATUS_MAP: Record<MapStatus, ReportStatus[]> = {
  open: ["queued", "published"],
  escalated: ["escalated"],
  resolved: ["resolved"],
};
const toMapStatus = (s: ReportStatus): MapStatus =>
  s === "escalated" ? "escalated" : s === "resolved" ? "resolved" : "open";

/** Public pins inside a bbox, newest first, paged by `_id` cursor. Rejected reports never appear. */
export async function queryMapPins(db: Db, q: MapQuery, pageSize = MAP_PAGE_SIZE): Promise<PinCollection> {
  const [w, s, e, n] = q.bbox;
  const statuses = (q.status.length ? q.status : (["open", "escalated", "resolved"] as MapStatus[])).flatMap(
    (x) => STATUS_MAP[x],
  );
  const filter: Filter<ReportDoc> = {
    status: { $in: statuses },
    location: {
      $geoWithin: {
        $geometry: {
          type: "Polygon",
          coordinates: [
            [
              [w, s],
              [e, s],
              [e, n],
              [w, n],
              [w, s],
            ],
          ],
        },
      },
    },
  };
  if (q.type.length) filter.issue_type = { $in: q.type };
  if (q.corp) filter.corporation = q.corp;
  if (q.cursor) filter._id = { $lt: new ObjectId(q.cursor) };

  const rows = await collections(db)
    .reports.find(filter, { projection: { location: 1, status: 1, issue_type: 1, confirmation_count: 1 } })
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .toArray();
  const page = rows.slice(0, pageSize);
  return {
    type: "FeatureCollection",
    features: page.map((r) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: r.location.coordinates },
      properties: {
        id: r._id.toHexString(),
        status: toMapStatus(r.status),
        issue_type: r.issue_type,
        count: r.confirmation_count,
      },
    })),
    next_cursor: rows.length > pageSize ? page.at(-1)!._id.toHexString() : null,
  };
}

/** Open vs resolved per ward or corporation (PRD FR-6). Sorted by most open issues. */
export async function leaderboard(db: Db, by: "ward" | "corporation", limit = 10): Promise<LeaderboardRow[]> {
  const key = by === "ward" ? "$ward_id" : "$corporation";
  const rows = await collections(db)
    .reports.aggregate<{
      _id: string;
      label: string;
      corporation: string;
      open: number;
      resolved: number;
      total: number;
    }>([
      { $match: { status: { $ne: "rejected" }, [by === "ward" ? "ward_id" : "corporation"]: { $type: "string" } } },
      {
        $group: {
          _id: key,
          label: { $first: by === "ward" ? "$ward_name" : "$corporation" },
          corporation: { $first: "$corporation" },
          open: { $sum: { $cond: [{ $in: ["$status", ["queued", "published", "escalated"]] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] } },
          total: { $sum: 1 },
        },
      },
      { $sort: { open: -1, total: -1, _id: 1 } },
      { $limit: limit },
    ])
    .toArray();
  return rows.map((r) => ({
    key: r._id,
    label: r.label,
    corporation: r.corporation,
    open: r.open,
    resolved: r.resolved,
    total: r.total,
    resolution_rate: r.total ? r.resolved / r.total : 0,
  }));
}
