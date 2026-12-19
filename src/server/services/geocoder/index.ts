import "server-only";
import { env } from "@/lib/env";
import { createGoogleGeocoder } from "./google";
import type { Geocoder } from "./types";

let instance: Geocoder | null = null;

export function geocoder(): Geocoder {
  instance ??= withReverseCache(createGoogleGeocoder({ apiKey: env().GOOGLE_MAPS_API_KEY }));
  return instance;
}

/** Tests can swap in a fake. */
export function setGeocoder(g: Geocoder | null) {
  instance = g;
}

/** Reverse geocoding is the hottest call (every pin drag) — memoise on a ~11 m grid. */
export function withReverseCache(inner: Geocoder, max = 1000): Geocoder {
  const cache = new Map<string, string | null>();
  return {
    ...inner,
    async reverse(lng, lat) {
      const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
      if (cache.has(key)) return cache.get(key)!;
      const value = await inner.reverse(lng, lat);
      if (cache.size >= max) cache.delete(cache.keys().next().value!);
      cache.set(key, value);
      return value;
    },
  };
}

export type { Geocoder };
