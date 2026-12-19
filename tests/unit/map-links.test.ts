import { describe, expect, it } from "vitest";
import { parseDms, parseLatLngPair, parseMapLink } from "@/lib/geo/map-links";

describe("parseMapLink — coordinates", () => {
  it.each([
    [
      "place URL prefers !3d!4d pin over @ viewport",
      "https://www.google.com/maps/place/Indiranagar+Metro/@12.9784,77.6380,17z/data=!3m1!4b1!4m6!3m5!1s0x3bae16!8m2!3d12.97834!4d77.63856!16s%2Fg%2F11",
      { lat: 12.97834, lng: 77.63856, precision: "place" },
    ],
    [
      "viewport only",
      "https://www.google.com/maps/@12.9716,77.5946,15z",
      { lat: 12.9716, lng: 77.5946, precision: "viewport" },
    ],
    ["?q=lat,lng", "https://www.google.com/maps?q=12.9716,77.5946", { lat: 12.9716, lng: 77.5946, precision: "query" }],
    [
      "maps.google.com ?q=",
      "https://maps.google.com/?q=12.9716,77.5946",
      { lat: 12.9716, lng: 77.5946, precision: "query" },
    ],
    [
      "encoded comma",
      "https://www.google.com/maps?q=12.9716%2C77.5946",
      { lat: 12.9716, lng: 77.5946, precision: "query" },
    ],
    [
      "space separated",
      "https://www.google.com/maps?q=12.9716+77.5946",
      { lat: 12.9716, lng: 77.5946, precision: "query" },
    ],
    [
      "loc: prefix",
      "https://maps.google.com/maps?q=loc:12.9716+77.5946",
      { lat: 12.9716, lng: 77.5946, precision: "query" },
    ],
    [
      "?ll=",
      "https://maps.google.com/maps?ll=12.9716,77.5946&z=16",
      { lat: 12.9716, lng: 77.5946, precision: "query" },
    ],
    [
      "api=1 search",
      "https://www.google.com/maps/search/?api=1&query=12.9352,77.6245",
      { lat: 12.9352, lng: 77.6245, precision: "query" },
    ],
    [
      "api=1 directions",
      "https://www.google.com/maps/dir/?api=1&destination=12.9352,77.6245",
      { lat: 12.9352, lng: 77.6245, precision: "query" },
    ],
    [
      "/maps/search/<lat,lng>",
      "https://www.google.com/maps/search/12.9716,+77.5946?entry=tts",
      { lat: 12.9716, lng: 77.5946, precision: "query" },
    ],
    [
      "DMS place",
      "https://www.google.com/maps/place/12%C2%B058'17.8%22N+77%C2%B035'40.6%22E/@12.9716,77.5946,17z",
      { lat: 12.971611, lng: 77.594611, precision: "query" },
    ],
    [
      "google.co.in",
      "https://www.google.co.in/maps/@12.9716,77.5946,15z",
      { lat: 12.9716, lng: 77.5946, precision: "viewport" },
    ],
    ["no scheme", "www.google.com/maps/@12.9716,77.5946,15z", { lat: 12.9716, lng: 77.5946, precision: "viewport" }],
    [
      "consent interstitial unwraps continue=",
      "https://consent.google.com/m?continue=https://www.google.com/maps/@12.9716,77.5946,15z&gl=IN",
      { lat: 12.9716, lng: 77.5946, precision: "viewport" },
    ],
  ])("%s", (_name, url, expected) => {
    const r = parseMapLink(url);
    expect(r.kind).toBe("coords");
    if (r.kind !== "coords") return;
    expect(r.lat).toBeCloseTo(expected.lat, 5);
    expect(r.lng).toBeCloseTo(expected.lng, 5);
    expect(r.precision).toBe(expected.precision);
  });
});

describe("parseMapLink — other kinds", () => {
  it.each([
    ["https://maps.app.goo.gl/AbCdEf123", "short"],
    ["https://goo.gl/maps/AbCdEf123", "short"],
    ["maps.app.goo.gl/AbCdEf123", "short"],
  ])("short link %s", (url, kind) => {
    expect(parseMapLink(url).kind).toBe(kind);
  });

  it("falls back to text for place-name-only links", () => {
    expect(parseMapLink("https://www.google.com/maps/place/Cubbon+Park")).toEqual({
      kind: "text",
      query: "Cubbon Park",
    });
    expect(parseMapLink("https://www.google.com/maps?q=Lalbagh%20West%20Gate")).toEqual({
      kind: "text",
      query: "Lalbagh West Gate",
    });
  });

  it.each([
    ["", "not_a_url"],
    ["hello world", "not_a_url"],
    ["https://evil.example.com/maps/@12.97,77.59,15z", "not_google_maps"],
    ["https://google.com.evil.io/maps/@12.97,77.59,15z", "not_google_maps"],
    ["https://www.google.com/search?q=12.97,77.59", "not_google_maps"],
    ["https://goo.gl/abc123", "not_google_maps"],
    ["https://bit.ly/maps", "not_google_maps"],
    ["javascript:alert(1)", "not_a_url"],
  ])("rejects %j", (url, reason) => {
    const r = parseMapLink(url);
    expect(r.kind).toBe("invalid");
    if (r.kind === "invalid") expect(r.reason).toBe(reason);
  });

  it("ignores out-of-range coordinates", () => {
    expect(parseMapLink("https://www.google.com/maps?q=99.1,77.5").kind).toBe("text");
  });
});

describe("pair / DMS helpers", () => {
  it("parses pairs", () => {
    expect(parseLatLngPair("12.97, 77.59")).toEqual({ lat: 12.97, lng: 77.59 });
    expect(parseLatLngPair("-33.86,151.2")).toEqual({ lat: -33.86, lng: 151.2 });
    expect(parseLatLngPair("Indiranagar")).toBeNull();
  });

  it("parses DMS with S/W hemispheres", () => {
    const r = parseDms(`33°51'54.5"S 151°12'35.6"E`);
    expect(r?.lat).toBeCloseTo(-33.865139, 5);
    expect(r?.lng).toBeCloseTo(151.209889, 5);
  });
});
