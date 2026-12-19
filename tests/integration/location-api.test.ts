import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as placeGET } from "@/app/api/location/place/route";
import { POST as resolvePOST } from "@/app/api/location/resolve/route";
import { GET as reverseGET } from "@/app/api/location/reverse/route";
import { GET as searchGET } from "@/app/api/location/search/route";
import { seedAll } from "@/server/db/seed/seed";
import { setGeocoder } from "@/server/services/geocoder";
import { fakeGeocoder } from "../helpers/fake-geocoder";
import { makeRequest } from "../helpers/request";
import { testDb } from "../setup/mongo";

let geo: ReturnType<typeof fakeGeocoder>;
let ipCounter = 0;
const freshIp = () => `198.51.100.${++ipCounter}`;

beforeAll(async () => {
  await seedAll(testDb());
});
beforeEach(() => {
  geo = fakeGeocoder();
  setGeocoder(geo);
});

describe("GET /api/location/reverse", () => {
  it("returns ward, corporation and address inside GBA", async () => {
    const res = await reverseGET(makeRequest("/api/location/reverse?lng=77.607&lat=12.9756", { ip: freshIp() }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      in_bounds: true,
      point: { type: "Point", coordinates: [77.607, 12.9756] },
      ward: { ward_id: "CENTRAL-025", corporation: "Central" },
      formatted_address: "MG Road, Bengaluru 560001",
    });
  });

  it("sets an httpOnly device cookie on first visit", async () => {
    const res = await reverseGET(makeRequest("/api/location/reverse?lng=77.607&lat=12.9756", { ip: freshIp() }));
    expect(res.headers.get("set-cookie")).toMatch(/p2a_did=[a-f0-9-]{36};.*HttpOnly/i);
  });

  it("rejects points outside Bengaluru with the PRD message", async () => {
    const res = await reverseGET(makeRequest("/api/location/reverse?lng=76.6394&lat=12.2958", { ip: freshIp() }));
    expect(await res.json()).toEqual({ in_bounds: false, message: "Pin2Action is currently live only for Bengaluru" });
    expect(geo.reverse).not.toHaveBeenCalled();
  });

  it("still locates when the geocoder is down (address null)", async () => {
    setGeocoder(fakeGeocoder({ reverse: async () => Promise.reject(new Error("down")) }));
    const body = await (
      await reverseGET(makeRequest("/api/location/reverse?lng=77.7499&lat=12.9698", { ip: freshIp() }))
    ).json();
    expect(body).toMatchObject({ in_bounds: true, ward: { corporation: "East" }, formatted_address: null });
  });

  it("400s on bad params", async () => {
    expect((await reverseGET(makeRequest("/api/location/reverse?lng=abc&lat=1", { ip: freshIp() }))).status).toBe(400);
  });

  it("rate limits per IP (60/min) regardless of device cookie", async () => {
    const ip = freshIp();
    let last: Response | undefined;
    for (let i = 0; i < 61; i++) {
      last = await reverseGET(
        makeRequest("/api/location/reverse?lng=77.607&lat=12.9756", {
          ip,
          cookie: `p2a_did=${crypto.randomUUID()}`,
        }),
      );
    }
    expect(last!.status).toBe(429);
    expect(last!.headers.get("RateLimit-Remaining")).toBe("0");
  });
});

describe("POST /api/location/resolve", () => {
  it("resolves a full Google Maps link to a located point", async () => {
    const res = await resolvePOST(
      makeRequest("/api/location/resolve", {
        method: "POST",
        ip: freshIp(),
        body: { url: "https://www.google.com/maps/place/X/@12.97,77.6,17z/data=!3d12.9698!4d77.7499" },
      }),
    );
    expect(await res.json()).toMatchObject({ in_bounds: true, ward: { ward_id: "EAST-038" } });
  });

  it("geocodes place-name-only links", async () => {
    const res = await resolvePOST(
      makeRequest("/api/location/resolve", {
        method: "POST",
        ip: freshIp(),
        body: { url: "https://www.google.com/maps/place/Lalbagh+Botanical+Garden" },
      }),
    );
    expect(geo.geocode).toHaveBeenCalledWith("Lalbagh Botanical Garden");
    expect(await res.json()).toMatchObject({ in_bounds: true, formatted_address: "Lalbagh, Bengaluru" });
  });

  it("422s on non-Google links with a friendly message", async () => {
    const res = await resolvePOST(
      makeRequest("/api/location/resolve", { method: "POST", ip: freshIp(), body: { url: "https://evil.example/x" } }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toMatch(/only google maps/i);
  });

  it("400s on malformed JSON", async () => {
    const res = await resolvePOST(
      makeRequest("/api/location/resolve", { method: "POST", ip: freshIp(), body: "{not json" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns out-of-bounds for links outside Bengaluru", async () => {
    const res = await resolvePOST(
      makeRequest("/api/location/resolve", {
        method: "POST",
        ip: freshIp(),
        body: { url: "https://www.google.com/maps/@13.0827,80.2707,15z" },
      }),
    );
    expect(await res.json()).toMatchObject({ in_bounds: false });
  });
});

describe("search + place", () => {
  it("returns suggestions", async () => {
    const res = await searchGET(makeRequest("/api/location/search?q=cubbon&session=sess-12345678", { ip: freshIp() }));
    expect((await res.json()).suggestions[0].primary).toBe("Cubbon Park");
  });

  it("returns empty suggestions for too-short queries without calling Google", async () => {
    const res = await searchGET(makeRequest("/api/location/search?q=c&session=sess-12345678", { ip: freshIp() }));
    expect(await res.json()).toEqual({ suggestions: [] });
    expect(geo.autocomplete).not.toHaveBeenCalled();
  });

  it("502s gracefully when Google fails", async () => {
    setGeocoder(fakeGeocoder({ autocomplete: async () => Promise.reject(new Error("x")) }));
    const res = await searchGET(makeRequest("/api/location/search?q=cubbon&session=sess-12345678", { ip: freshIp() }));
    expect(res.status).toBe(502);
  });

  it("place details are located with the known address (no extra reverse call)", async () => {
    const res = await placeGET(
      makeRequest("/api/location/place?id=place-abcdefghij&session=sess-12345678", { ip: freshIp() }),
    );
    expect(await res.json()).toMatchObject({ in_bounds: true, formatted_address: "Cubbon Park, Bengaluru" });
    expect(geo.reverse).not.toHaveBeenCalled();
  });
});
