import { vi } from "vitest";
import type { Geocoder } from "@/server/services/geocoder/types";

export function fakeGeocoder(overrides: Partial<Geocoder> = {}) {
  return {
    autocomplete: vi.fn(async () => [{ place_id: "place-abcdefghij", primary: "Cubbon Park", secondary: "Bengaluru" }]),
    placeDetails: vi.fn(async () => ({ lng: 77.5929, lat: 12.9763, formatted_address: "Cubbon Park, Bengaluru" })),
    reverse: vi.fn(async () => "MG Road, Bengaluru 560001"),
    geocode: vi.fn(async () => ({ lng: 77.5848, lat: 12.9507, formatted_address: "Lalbagh, Bengaluru" })),
    ...overrides,
  } satisfies Geocoder;
}
