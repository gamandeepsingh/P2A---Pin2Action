import "server-only";
import { BENGALURU_BBOX, BENGALURU_CENTER } from "@/lib/geo/bengaluru";
import { GeocoderError, type GeoResult, type Geocoder, type PlaceSuggestion } from "./types";

const BASE = "https://maps.googleapis.com/maps/api";
const TIMEOUT_MS = 6_000;

interface GoogleOpts {
  apiKey: string;
  fetchImpl?: typeof fetch;
}

type GStatus = "OK" | "ZERO_RESULTS" | string;

/**
 * Google Maps Platform geocoder (Places Autocomplete + Place Details + Geocoding),
 * biased and restricted to Bengaluru. The API key is only ever used server-side.
 */
export function createGoogleGeocoder({ apiKey, fetchImpl }: GoogleOpts): Geocoder {
  async function call<T extends { status: GStatus; error_message?: string }>(
    path: string,
    params: Record<string, string>,
  ): Promise<T> {
    const url = new URL(`${BASE}/${path}`);
    for (const [k, v] of Object.entries({ ...params, key: apiKey })) url.searchParams.set(k, v);
    let res: Response;
    try {
      // resolve fetch lazily so test interceptors (MSW) and runtime patches apply
      res = await (fetchImpl ?? globalThis.fetch)(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new GeocoderError("Geocoder unreachable", "NETWORK");
    }
    if (!res.ok) throw new GeocoderError(`Geocoder HTTP ${res.status}`, `HTTP_${res.status}`);
    const body = (await res.json()) as T;
    if (body.status !== "OK" && body.status !== "ZERO_RESULTS") {
      // error_message can echo request details — never include the key; status is enough.
      throw new GeocoderError(`Geocoder error: ${body.status}`, body.status);
    }
    return body;
  }

  const [cLng, cLat] = BENGALURU_CENTER;
  const b = BENGALURU_BBOX;

  return {
    async autocomplete(input, sessionToken) {
      const q = input.trim();
      if (q.length < 2) return [];
      const body = await call<{
        status: GStatus;
        predictions?: {
          place_id: string;
          description: string;
          structured_formatting?: { main_text: string; secondary_text?: string };
        }[];
      }>("place/autocomplete/json", {
        input: q.slice(0, 120),
        sessiontoken: sessionToken,
        location: `${cLat},${cLng}`,
        radius: "25000",
        strictbounds: "true",
        components: "country:in",
        language: "en",
      });
      return (body.predictions ?? []).slice(0, 6).map<PlaceSuggestion>((p) => ({
        place_id: p.place_id,
        primary: p.structured_formatting?.main_text ?? p.description,
        secondary: p.structured_formatting?.secondary_text ?? "",
      }));
    },

    async placeDetails(placeId, sessionToken) {
      const body = await call<{
        status: GStatus;
        result?: { formatted_address?: string; name?: string; geometry?: { location: { lat: number; lng: number } } };
      }>("place/details/json", {
        place_id: placeId,
        sessiontoken: sessionToken,
        fields: "geometry/location,formatted_address,name",
        language: "en",
      });
      const loc = body.result?.geometry?.location;
      if (!loc) return null;
      return {
        lat: loc.lat,
        lng: loc.lng,
        formatted_address: body.result?.formatted_address ?? body.result?.name ?? "",
      };
    },

    async reverse(lng, lat) {
      const body = await call<{
        status: GStatus;
        results?: { formatted_address: string; types: string[] }[];
      }>("geocode/json", { latlng: `${lat},${lng}`, language: "en" });
      const best = (body.results ?? []).find((r) => !r.types.includes("plus_code"));
      return best?.formatted_address ?? null;
    },

    async geocode(text) {
      const body = await call<{
        status: GStatus;
        results?: { formatted_address: string; geometry: { location: { lat: number; lng: number } } }[];
      }>("geocode/json", {
        address: text.slice(0, 200),
        bounds: `${b.minLat},${b.minLng}|${b.maxLat},${b.maxLng}`,
        components: "country:IN",
        region: "in",
        language: "en",
      });
      const r = body.results?.[0];
      return r
        ? { lat: r.geometry.location.lat, lng: r.geometry.location.lng, formatted_address: r.formatted_address }
        : null;
    },
  };
}

export type { GeoResult, Geocoder, PlaceSuggestion };
