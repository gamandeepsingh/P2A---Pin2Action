import type { Db } from "mongodb";
import { isInBengaluruBBox, type LngLat } from "@/lib/geo/bengaluru";
import { collections } from "@/server/db/collections";
import type { Corporation } from "@/server/db/types";

export interface WardMatch {
  ward_id: string;
  ward_no: number;
  ward_name: string;
  ward_name_kn?: string;
  corporation: Corporation;
  /** "exact" = point inside polygon; "nearest" = snapped to a ward within the edge tolerance. */
  match: "exact" | "nearest";
}

/** Points just outside a ward polygon (road on the boundary, GPS drift) snap to the nearest ward. */
export const EDGE_TOLERANCE_M = 750;

const projection = { geometry: 0 } as const;

export async function findWardForPoint(db: Db, [lng, lat]: LngLat): Promise<WardMatch | null> {
  if (!isInBengaluruBBox(lng, lat)) return null;
  const { wards } = collections(db);
  const point = { type: "Point" as const, coordinates: [lng, lat] };

  const exact = await wards.findOne({ geometry: { $geoIntersects: { $geometry: point } } }, { projection });
  if (exact) return toMatch(exact, "exact");

  const nearest = await wards.findOne(
    { geometry: { $near: { $geometry: point, $maxDistance: EDGE_TOLERANCE_M } } },
    { projection },
  );
  return nearest ? toMatch(nearest, "nearest") : null;
}

function toMatch(
  w: { _id: string; ward_no: number; ward_name: string; ward_name_kn?: string; corporation: Corporation },
  match: WardMatch["match"],
): WardMatch {
  return {
    ward_id: w._id,
    ward_no: w.ward_no,
    ward_name: w.ward_name,
    ward_name_kn: w.ward_name_kn,
    corporation: w.corporation,
    match,
  };
}
