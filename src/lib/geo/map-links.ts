/**
 * Google Maps link parsing (PRD FR-1). Pure — no network. Short links are
 * expanded server-side by `resolveMapLink`, then parsed here.
 */

export type ParsedMapLink =
  | { kind: "coords"; lng: number; lat: number; precision: "place" | "query" | "viewport" }
  | { kind: "text"; query: string }
  | { kind: "short"; url: string }
  | { kind: "invalid"; reason: "not_a_url" | "not_google_maps" };

/** Hosts whose links we expand by following redirects. */
export const SHORT_LINK_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);

/** Google Maps hosts we parse (and may be redirected to). */
export const MAPS_HOSTS = new Set([
  "google.com",
  "www.google.com",
  "maps.google.com",
  "google.co.in",
  "www.google.co.in",
  "maps.google.co.in",
]);

/** Consent interstitial — never fetched, we only read its `continue` param. */
export const CONSENT_HOST = "consent.google.com";

const NUM = String.raw`-?\d{1,3}(?:\.\d+)?`;
const PAIR = new RegExp(String.raw`^\s*(?:loc:\s*)?(${NUM})\s*[, +]\s*(${NUM})\s*$`);

function validLatLng(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function safeDecode(s: string): string {
  let out = s;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(out.replace(/\+/g, " "));
      if (next === out) break;
      out = next;
    } catch {
      break;
    }
  }
  return out;
}

/** "12.97,77.59" / "12.97 77.59" / "loc:12.97+77.59" → coords (lat first, as Google writes them). */
export function parseLatLngPair(s: string): { lat: number; lng: number } | null {
  const m = PAIR.exec(safeDecode(s));
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return validLatLng(lat, lng) ? { lat, lng } : null;
}

/** 12°58'17.8"N 77°35'40.6"E → decimal. */
export function parseDms(s: string): { lat: number; lng: number } | null {
  const re =
    /(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]?\s*([NS])[\s,+]*(\d{1,3})°\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)["″]?\s*([EW])/i;
  const m = re.exec(safeDecode(s));
  if (!m) return null;
  const dec = (d: string, mi: string, se: string, h: string) =>
    (Number(d) + Number(mi) / 60 + Number(se) / 3600) * (/[SW]/i.test(h) ? -1 : 1);
  const lat = dec(m[1], m[2], m[3], m[4]);
  const lng = dec(m[5], m[6], m[7], m[8]);
  return validLatLng(lat, lng) ? { lat, lng } : null;
}

function toUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 4096) return null;
  try {
    return new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
}

export function parseMapLink(input: string): ParsedMapLink {
  const url = toUrl(input);
  if (!url) return { kind: "invalid", reason: "not_a_url" };
  const host = url.hostname.toLowerCase();

  if (SHORT_LINK_HOSTS.has(host)) {
    if (host === "goo.gl" && !url.pathname.startsWith("/maps")) return { kind: "invalid", reason: "not_google_maps" };
    return { kind: "short", url: url.toString() };
  }

  if (host === CONSENT_HOST) {
    const cont = url.searchParams.get("continue");
    return cont ? parseMapLink(cont) : { kind: "invalid", reason: "not_google_maps" };
  }

  if (!MAPS_HOSTS.has(host)) return { kind: "invalid", reason: "not_google_maps" };
  if (!(host.startsWith("maps.") || url.pathname.startsWith("/maps"))) {
    return { kind: "invalid", reason: "not_google_maps" };
  }

  const full = safeDecode(url.pathname + url.search + url.hash);

  // 1. Exact place pin: data=...!3d<lat>!4d<lng>
  const place = new RegExp(String.raw`!3d(${NUM})!4d(${NUM})`).exec(full);
  if (place) {
    const lat = Number(place[1]);
    const lng = Number(place[2]);
    if (validLatLng(lat, lng)) return { kind: "coords", lat, lng, precision: "place" };
  }

  // 2. Coordinates in query params (?q= ?query= ?ll= ?destination= ?daddr= ?center=)
  for (const key of ["q", "query", "ll", "destination", "daddr", "center", "sll"]) {
    const v = url.searchParams.get(key);
    const pair = v ? parseLatLngPair(v) : null;
    if (pair) return { kind: "coords", ...pair, precision: "query" };
  }

  // 3. /maps/search/<lat,lng> or /maps/place/<lat,lng | DMS>
  const seg = /\/maps\/(?:search|place)\/([^/@?#]+)/.exec(safeDecode(url.pathname));
  if (seg) {
    const pair = parseLatLngPair(seg[1]) ?? parseDms(seg[1]);
    if (pair) return { kind: "coords", ...pair, precision: "query" };
  }

  // 4. Viewport centre: /@<lat>,<lng>,<zoom>z
  const at = new RegExp(String.raw`@(${NUM}),(${NUM})`).exec(full);
  if (at) {
    const lat = Number(at[1]);
    const lng = Number(at[2]);
    if (validLatLng(lat, lng)) return { kind: "coords", lat, lng, precision: "viewport" };
  }

  // 5. No coordinates — fall back to geocoding the place name / query text.
  const text = url.searchParams.get("q") ?? url.searchParams.get("query") ?? seg?.[1];
  if (text && text.trim()) return { kind: "text", query: safeDecode(text).trim().slice(0, 200) };

  return { kind: "invalid", reason: "not_google_maps" };
}
