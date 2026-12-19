import { ObjectId } from "mongodb";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as mapGET } from "@/app/api/map/reports/route";
import { GET as reportGET } from "@/app/api/reports/[id]/route";
import { MapQuerySchema } from "@/lib/map-api";
import { collections } from "@/server/db/collections";
import { ensureIndexes } from "@/server/db/indexes";
import { leaderboard, queryMapPins } from "@/server/reports/map";
import { reportDoc } from "../helpers/reports";
import { makeRequest } from "../helpers/request";
import { testDb } from "../setup/mongo";

const CITY = "77.4,12.8,77.85,13.2";
const q = (over: Record<string, string> = {}) => MapQuerySchema.parse({ bbox: CITY, ...over });

const docs = [
  reportDoc({
    at: [77.6065, 12.9755],
    status: "published",
    issue_type: "pothole",
    corporation: "Central",
    ward_id: "CENTRAL-025",
    ward_name: "Ashokanagar",
  }),
  reportDoc({
    at: [77.607, 12.976],
    status: "queued",
    issue_type: "garbage_blackspot",
    corporation: "Central",
    ward_id: "CENTRAL-025",
    ward_name: "Ashokanagar",
  }),
  reportDoc({
    at: [77.75, 12.97],
    status: "escalated",
    issue_type: "pothole",
    corporation: "East",
    ward_id: "EAST-038",
    ward_name: "Whitefield",
    confirmation_count: 7,
  }),
  reportDoc({
    at: [77.75, 12.971],
    status: "resolved",
    issue_type: "pothole",
    corporation: "East",
    ward_id: "EAST-038",
    ward_name: "Whitefield",
  }),
  reportDoc({
    at: [77.5, 13.1],
    status: "rejected",
    issue_type: "pothole",
    corporation: "North",
    ward_id: "NORTH-001",
    ward_name: "Yelahanka",
  }),
];

beforeAll(async () => {
  await ensureIndexes(testDb());
  await collections(testDb()).reports.insertMany(docs);
});

describe("queryMapPins", () => {
  it("returns every public report in the city, never rejected ones", async () => {
    const pins = await queryMapPins(testDb(), q());
    expect(pins.features).toHaveLength(4);
    expect(pins.features.map((f) => f.properties.status).sort()).toEqual(["escalated", "open", "open", "resolved"]);
    expect(JSON.stringify(pins)).not.toMatch(/fingerprint|fp-/);
  });

  it("respects the bbox", async () => {
    const central = await queryMapPins(testDb(), q({ bbox: "77.6,12.97,77.61,12.98" }));
    expect(central.features).toHaveLength(2);
    const nowhere = await queryMapPins(testDb(), q({ bbox: "77.41,12.81,77.42,12.82" }));
    expect(nowhere.features).toHaveLength(0);
  });

  it("filters by type, status and corporation", async () => {
    expect((await queryMapPins(testDb(), q({ type: "garbage_blackspot" }))).features).toHaveLength(1);
    expect((await queryMapPins(testDb(), q({ status: "escalated,resolved" }))).features).toHaveLength(2);
    expect((await queryMapPins(testDb(), q({ status: "open" }))).features).toHaveLength(2);
    expect((await queryMapPins(testDb(), q({ corp: "East", type: "pothole" }))).features).toHaveLength(2);
  });

  it("pages with a cursor, newest first, without repeats", async () => {
    const p1 = await queryMapPins(testDb(), q(), 3);
    expect(p1.features).toHaveLength(3);
    expect(p1.next_cursor).not.toBeNull();
    const p2 = await queryMapPins(testDb(), q({ cursor: p1.next_cursor! }), 3);
    expect(p2.features).toHaveLength(1);
    expect(p2.next_cursor).toBeNull();
    const ids = [...p1.features, ...p2.features].map((f) => f.properties.id);
    expect(new Set(ids).size).toBe(4);
  });
});

describe("leaderboard", () => {
  it("counts open vs resolved by corporation and by ward", async () => {
    const corps = await leaderboard(testDb(), "corporation");
    expect(corps).toEqual([
      { key: "Central", label: "Central", corporation: "Central", open: 2, resolved: 0, total: 2, resolution_rate: 0 },
      { key: "East", label: "East", corporation: "East", open: 1, resolved: 1, total: 2, resolution_rate: 0.5 },
    ]);
    const wards = await leaderboard(testDb(), "ward");
    expect(wards.map((w) => [w.label, w.open])).toEqual([
      ["Ashokanagar", 2],
      ["Whitefield", 1],
    ]);
  });
});

describe("map API", () => {
  const get = (qs: string) => mapGET(makeRequest(`/api/map/reports?${qs}`, { ip: "203.0.113.77" }));

  it("serves GeoJSON with a short public cache", async () => {
    const res = await get(`bbox=${CITY}&status=open`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/s-maxage=30/);
    const body = await res.json();
    expect(body.type).toBe("FeatureCollection");
    expect(body.features).toHaveLength(2);
  });

  it.each([
    "",
    "bbox=1,2,3",
    "bbox=77.8,12.9,77.6,13.0",
    "bbox=a,b,c,d",
    `bbox=${CITY}&type=volcano`,
    `bbox=${CITY}&cursor=xyz`,
  ])("400s on %s", async (qs) => {
    expect((await get(qs)).status).toBe(400);
  });

  it("GET /api/reports/:id returns the public view, 404 for rejected", async () => {
    const ok = await reportGET(makeRequest(`/api/reports/x`), {
      params: Promise.resolve({ id: docs[0]._id!.toHexString() }),
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).issue_type).toBe("pothole");
    const rejected = await reportGET(makeRequest(`/api/reports/x`), {
      params: Promise.resolve({ id: docs[4]._id!.toHexString() }),
    });
    expect(rejected.status).toBe(404);
    const missing = await reportGET(makeRequest(`/api/reports/x`), {
      params: Promise.resolve({ id: new ObjectId().toHexString() }),
    });
    expect(missing.status).toBe(404);
  });
});
