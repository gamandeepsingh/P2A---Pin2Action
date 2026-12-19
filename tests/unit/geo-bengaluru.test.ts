import { describe, expect, it } from "vitest";
import { distanceMeters, isInBengaluruBBox, toGeoPoint } from "@/lib/geo/bengaluru";

describe("Bengaluru geo helpers", () => {
  it.each([
    ["MG Road", 77.607, 12.9756, true],
    ["Whitefield", 77.7499, 12.9698, true],
    ["Yelahanka", 77.5963, 13.1007, true],
    ["Mysuru", 76.6394, 12.2958, false],
    ["Chennai", 80.2707, 13.0827, false],
    ["Airport (outside GBA)", 77.7066, 13.1986, false],
    ["swapped lat/lng", 12.9716, 77.5946, false],
    ["NaN", Number.NaN, 12.9, false],
  ])("bbox check: %s", (_name, lng, lat, expected) => {
    expect(isInBengaluruBBox(lng, lat)).toBe(expected);
  });

  it("builds a GeoJSON point in [lng, lat] order and rounds to 7 dp", () => {
    expect(toGeoPoint(77.123456789, 12.987654321)).toEqual({ type: "Point", coordinates: [77.1234568, 12.9876543] });
  });

  it("rejects invalid coordinates", () => {
    expect(() => toGeoPoint(200, 12)).toThrow();
    expect(() => toGeoPoint(77, Number.POSITIVE_INFINITY)).toThrow();
  });

  it("computes haversine distance", () => {
    // ~111.2 m per 0.001° latitude
    expect(distanceMeters([77.6, 12.97], [77.6, 12.971])).toBeCloseTo(111.2, 0);
    expect(distanceMeters([77.6, 12.97], [77.6, 12.97])).toBe(0);
  });
});
