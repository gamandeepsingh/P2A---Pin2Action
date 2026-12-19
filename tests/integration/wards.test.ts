import { beforeAll, describe, expect, it } from "vitest";
import { collections } from "@/server/db/collections";
import { seedAll } from "@/server/db/seed/seed";
import { findWardForPoint } from "@/server/geo/ward-lookup";
import { testDb } from "../setup/mongo";

beforeAll(async () => {
  await seedAll(testDb());
});

describe("ward seeding", () => {
  it("loads all 369 GBA wards into a 2dsphere-indexed collection", async () => {
    const { wards } = collections(testDb());
    expect(await wards.countDocuments()).toBe(369);
    const counts = await wards.aggregate([{ $group: { _id: "$corporation", n: { $sum: 1 } } }]).toArray();
    expect(Object.fromEntries(counts.map((c) => [c._id, c.n]))).toEqual({
      West: 112,
      North: 72,
      South: 72,
      Central: 63,
      East: 50,
    });
  });

  it("loads 5 corporations", async () => {
    expect(await collections(testDb()).corporations.countDocuments()).toBe(5);
  });

  it("is idempotent", async () => {
    const again = await seedAll(testDb());
    expect(again.wards.upserted).toBe(0);
    expect(again.authorities.inserted).toBe(0);
    expect(await collections(testDb()).wards.countDocuments()).toBe(369);
  });

  it("does not overwrite admin edits to authorities on re-seed", async () => {
    const { authorities } = collections(testDb());
    await authorities.updateOne({ handle: "@BECCUPDATES" }, { $set: { verified: true } });
    await seedAll(testDb());
    expect((await authorities.findOne({ handle: "@BECCUPDATES" }))?.verified).toBe(true);
  });
});

describe("findWardForPoint ($geoIntersects)", () => {
  it.each([
    ["MG Road", 77.607, 12.9756, "CENTRAL-025", "Central"],
    ["Indiranagar 100ft Rd", 77.6408, 12.9719, "CENTRAL-023", "Central"],
    ["Jayanagar", 77.5838, 12.925, "SOUTH-007", "South"],
    ["Koramangala", 77.6245, 12.9352, "SOUTH-028", "South"],
    ["Whitefield", 77.7499, 12.9698, "EAST-038", "East"],
    ["Hebbal", 77.597, 13.0358, "NORTH-056", "North"],
    ["Yelahanka", 77.5963, 13.1007, "NORTH-003", "North"],
    ["Kengeri", 77.4826, 12.9128, "WEST-021", "West"],
  ])("%s → %s (%s)", async (_n, lng, lat, wardId, corp) => {
    const m = await findWardForPoint(testDb(), [lng, lat]);
    expect(m).toMatchObject({ ward_id: wardId, corporation: corp, match: "exact" });
  });

  it("returns null outside Bengaluru", async () => {
    expect(await findWardForPoint(testDb(), [76.6394, 12.2958])).toBeNull(); // Mysuru
    expect(await findWardForPoint(testDb(), [77.7066, 13.1986])).toBeNull(); // airport
  });

  it("returns null for Electronic City (inside bbox, outside GBA limits)", async () => {
    expect(await findWardForPoint(testDb(), [77.66, 12.8452])).toBeNull();
  });

  it("snaps a point just outside the GBA edge to the nearest ward", async () => {
    const { wards } = collections(testDb());
    // the westernmost vertex of the whole city is on the GBA outer boundary
    let west: number[] = [Infinity, 0];
    for await (const w of wards.find({}, { projection: { geometry: 1 } })) {
      const rings =
        w.geometry.type === "Polygon" ? [w.geometry.coordinates[0]] : w.geometry.coordinates.map((p) => p[0]);
      for (const ring of rings) for (const pt of ring) if (pt[0] < west[0]) west = pt;
    }
    const outside: [number, number] = [west[0] - 0.0014, west[1]]; // ~150 m further west
    expect(
      await wards.findOne({ geometry: { $geoIntersects: { $geometry: { type: "Point", coordinates: outside } } } }),
    ).toBeNull();
    expect((await findWardForPoint(testDb(), outside))?.match).toBe("nearest");
  });

  it("does not snap points far beyond the edge tolerance", async () => {
    expect(await findWardForPoint(testDb(), [77.452, 12.83])).toBeNull();
  });
});
