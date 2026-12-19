import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createGoogleGeocoder } from "@/server/services/geocoder/google";
import { withReverseCache } from "@/server/services/geocoder";
import { GeocoderError } from "@/server/services/geocoder/types";

const BASE = "https://maps.googleapis.com/maps/api";
const seen: URL[] = [];
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  seen.length = 0;
});
afterAll(() => server.close());

const g = createGoogleGeocoder({ apiKey: "KEY123" });

describe("Google geocoder", () => {
  it("autocomplete is restricted to Bengaluru and maps predictions", async () => {
    server.use(
      http.get(`${BASE}/place/autocomplete/json`, ({ request }) => {
        seen.push(new URL(request.url));
        return HttpResponse.json({
          status: "OK",
          predictions: [
            {
              place_id: "p1",
              description: "100 Feet Rd, Indiranagar",
              structured_formatting: { main_text: "100 Feet Rd", secondary_text: "Indiranagar, Bengaluru" },
            },
          ],
        });
      }),
    );
    expect(await g.autocomplete("100 feet", "sess-1")).toEqual([
      { place_id: "p1", primary: "100 Feet Rd", secondary: "Indiranagar, Bengaluru" },
    ]);
    const p = seen[0].searchParams;
    expect(p.get("strictbounds")).toBe("true");
    expect(p.get("components")).toBe("country:in");
    expect(p.get("sessiontoken")).toBe("sess-1");
    expect(p.get("key")).toBe("KEY123");
  });

  it("skips the network for 1-character input", async () => {
    expect(await g.autocomplete(" a ", "s")).toEqual([]);
  });

  it("place details returns coords + address", async () => {
    server.use(
      http.get(`${BASE}/place/details/json`, () =>
        HttpResponse.json({
          status: "OK",
          result: {
            formatted_address: "Cubbon Park, Bengaluru",
            geometry: { location: { lat: 12.9763, lng: 77.5929 } },
          },
        }),
      ),
    );
    expect(await g.placeDetails("p1", "s")).toEqual({
      lat: 12.9763,
      lng: 77.5929,
      formatted_address: "Cubbon Park, Bengaluru",
    });
  });

  it("reverse skips plus-code results", async () => {
    server.use(
      http.get(`${BASE}/geocode/json`, () =>
        HttpResponse.json({
          status: "OK",
          results: [
            { formatted_address: "XHGW+5R Bengaluru", types: ["plus_code"] },
            { formatted_address: "MG Road, Bengaluru 560001", types: ["route"] },
          ],
        }),
      ),
    );
    expect(await g.reverse(77.607, 12.9756)).toBe("MG Road, Bengaluru 560001");
  });

  it("geocode text is bounded to Bengaluru", async () => {
    server.use(
      http.get(`${BASE}/geocode/json`, ({ request }) => {
        seen.push(new URL(request.url));
        return HttpResponse.json({
          status: "OK",
          results: [{ formatted_address: "Lalbagh", geometry: { location: { lat: 12.9507, lng: 77.5848 } } }],
        });
      }),
    );
    expect(await g.geocode("Lalbagh")).toMatchObject({ lat: 12.9507, lng: 77.5848 });
    expect(seen[0].searchParams.get("bounds")).toMatch(/^12\.82,77\.445\|13\.157,77\.8$/);
  });

  it("ZERO_RESULTS is not an error", async () => {
    server.use(http.get(`${BASE}/geocode/json`, () => HttpResponse.json({ status: "ZERO_RESULTS", results: [] })));
    expect(await g.geocode("nowhere")).toBeNull();
    expect(await g.reverse(77.6, 12.9)).toBeNull();
  });

  it("API errors throw without leaking the key", async () => {
    server.use(
      http.get(`${BASE}/geocode/json`, () =>
        HttpResponse.json({ status: "REQUEST_DENIED", error_message: "The provided API key KEY123 is invalid." }),
      ),
    );
    const err = await g.reverse(77.6, 12.9).catch((e) => e);
    expect(err).toBeInstanceOf(GeocoderError);
    expect(err.status).toBe("REQUEST_DENIED");
    expect(String(err.message)).not.toContain("KEY123");
  });

  it("network failures throw GeocoderError", async () => {
    server.use(http.get(`${BASE}/geocode/json`, () => HttpResponse.error()));
    await expect(g.reverse(77.6, 12.9)).rejects.toMatchObject({ status: "NETWORK" });
  });
});

describe("withReverseCache", () => {
  it("memoises on a ~11 m grid", async () => {
    const reverse = vi.fn(async () => "addr");
    const cached = withReverseCache({ autocomplete: vi.fn(), placeDetails: vi.fn(), geocode: vi.fn(), reverse }, 2);
    await cached.reverse(77.60001, 12.97001);
    await cached.reverse(77.60002, 12.97002); // same 4-dp cell
    expect(reverse).toHaveBeenCalledTimes(1);
    await cached.reverse(77.61, 12.98);
    await cached.reverse(77.62, 12.99); // evicts the oldest
    await cached.reverse(77.60001, 12.97001);
    expect(reverse).toHaveBeenCalledTimes(4);
  });
});
