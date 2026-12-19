import "server-only";
import type { Db } from "mongodb";
import { isInBengaluruBBox, OUT_OF_BOUNDS_MESSAGE, toGeoPoint, type GeoPoint } from "@/lib/geo/bengaluru";
import type { Geocoder } from "@/server/services/geocoder/types";
import { findWardForPoint, type WardMatch } from "@/server/geo/ward-lookup";

export type LocateResult =
  | { in_bounds: true; point: GeoPoint; ward: WardMatch; formatted_address: string | null }
  | { in_bounds: false; message: string };

/** Normalise any coordinate into a GBA-validated point with ward + human address (PRD FR-1, FR-3). */
export async function locate(
  db: Db,
  geocoder: Geocoder,
  lng: number,
  lat: number,
  knownAddress?: string | null,
): Promise<LocateResult> {
  if (!isInBengaluruBBox(lng, lat)) return { in_bounds: false, message: OUT_OF_BOUNDS_MESSAGE };
  const ward = await findWardForPoint(db, [lng, lat]);
  if (!ward) return { in_bounds: false, message: OUT_OF_BOUNDS_MESSAGE };

  let formatted_address = knownAddress ?? null;
  if (!formatted_address) {
    // Address is nice-to-have: never fail the location because the geocoder is down.
    formatted_address = await geocoder.reverse(lng, lat).catch(() => null);
  }
  return { in_bounds: true, point: toGeoPoint(lng, lat), ward, formatted_address };
}
