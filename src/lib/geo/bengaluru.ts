/**
 * Greater Bengaluru geography helpers (pure, client + server safe).
 * BBOX derived from the 5 GBA corporation boundaries (OSM) plus a ~1.5 km margin.
 */
export const BENGALURU_BBOX = {
  minLng: 77.445,
  minLat: 12.82,
  maxLng: 77.8,
  maxLat: 13.157,
} as const;

export const BENGALURU_CENTER: LngLat = [77.5946, 12.9716];

export const OUT_OF_BOUNDS_MESSAGE = "Pin2Action is currently live only for Bengaluru";

export type LngLat = [lng: number, lat: number];

export interface GeoPoint {
  type: "Point";
  coordinates: LngLat;
}

export function isValidLngLat(lng: number, lat: number): boolean {
  return Number.isFinite(lng) && Number.isFinite(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

export function isInBengaluruBBox(lng: number, lat: number): boolean {
  const b = BENGALURU_BBOX;
  return isValidLngLat(lng, lat) && lng >= b.minLng && lng <= b.maxLng && lat >= b.minLat && lat <= b.maxLat;
}

/** Normalise to a GeoJSON Point with coordinates rounded to ~1 cm (7 dp). */
export function toGeoPoint(lng: number, lat: number): GeoPoint {
  if (!isValidLngLat(lng, lat)) throw new Error("Invalid coordinates");
  const r = (n: number) => Math.round(n * 1e7) / 1e7;
  return { type: "Point", coordinates: [r(lng), r(lat)] };
}

/** Great-circle distance in metres (haversine). */
export function distanceMeters(a: LngLat, b: LngLat): number {
  const R = 6_371_008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
