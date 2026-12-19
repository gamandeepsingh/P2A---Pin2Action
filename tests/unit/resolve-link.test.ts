import { describe, expect, it, vi } from "vitest";
import { isAllowedHop, resolveMapLink } from "@/server/location/resolve-link";

function redirect(to: string, status = 302) {
  return new Response(null, { status, headers: { location: to } });
}

type Fake = Response | Error | (() => Response);

function fakeFetch(map: Record<string, Fake>) {
  const calls: string[] = [];
  const impl = vi.fn(async (input: string | URL | Request) => {
    const url = input.toString();
    calls.push(url);
    const r = map[url];
    if (!r) throw new Error(`unexpected fetch ${url}`);
    if (r instanceof Error) throw r;
    return typeof r === "function" ? r() : r;
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

describe("isAllowedHop", () => {
  it.each([
    ["https://maps.app.goo.gl/x", true],
    ["https://www.google.com/maps/@1,2,3z", true],
    ["https://consent.google.com/m?continue=x", true],
    ["http://maps.app.goo.gl/x", false],
    ["https://maps.app.goo.gl:8443/x", false],
    ["https://user:pw@www.google.com/maps", false],
    ["https://169.254.169.254/latest/meta-data", false],
    ["https://localhost/maps", false],
    ["https://127.0.0.1/maps", false],
    ["https://www.google.com.attacker.io/maps", false],
    ["file:///etc/passwd", false],
  ])("%s → %s", (url, ok) => {
    expect(isAllowedHop(new URL(url))).toBe(ok);
  });
});

describe("resolveMapLink", () => {
  it("returns full links without any network call", async () => {
    const { impl, calls } = fakeFetch({});
    const r = await resolveMapLink("https://www.google.com/maps/@12.9716,77.5946,15z", impl);
    expect(r).toMatchObject({ ok: true, result: { kind: "coords", lat: 12.9716, lng: 77.5946 } });
    expect(calls).toEqual([]);
  });

  it("expands a maps.app.goo.gl short link", async () => {
    const { impl, calls } = fakeFetch({
      "https://maps.app.goo.gl/AbC123": redirect(
        "https://www.google.com/maps/place/X/@12.97,77.63,17z/data=!3m1!4b1!8m2!3d12.97834!4d77.63856",
      ),
    });
    const r = await resolveMapLink("https://maps.app.goo.gl/AbC123", impl);
    expect(r).toMatchObject({ ok: true, result: { kind: "coords", lat: 12.97834, lng: 77.63856, precision: "place" } });
    expect(calls).toHaveLength(1);
  });

  it("follows a chain and unwraps the consent interstitial without fetching it", async () => {
    const { impl, calls } = fakeFetch({
      "https://goo.gl/maps/old": redirect("https://maps.app.goo.gl/new", 301),
      "https://maps.app.goo.gl/new": redirect(
        "https://consent.google.com/m?continue=https%3A%2F%2Fwww.google.com%2Fmaps%3Fq%3D12.93%2C77.62",
      ),
    });
    const r = await resolveMapLink("https://goo.gl/maps/old", impl);
    expect(r).toMatchObject({ ok: true, result: { kind: "coords", lat: 12.93, lng: 77.62 } });
    expect(calls).toEqual(["https://goo.gl/maps/old", "https://maps.app.goo.gl/new"]);
  });

  it("refuses redirects to non-allowlisted hosts (SSRF)", async () => {
    for (const target of [
      "http://169.254.169.254/latest/meta-data/",
      "https://internal.corp.local/maps/@1,2",
      "http://www.google.com/maps/@12.97,77.59,15z",
      "https://localhost:3000/admin",
    ]) {
      const { impl } = fakeFetch({ "https://maps.app.goo.gl/x": redirect(target) });
      expect(await resolveMapLink("https://maps.app.goo.gl/x", impl)).toEqual({ ok: false, error: "unsafe_redirect" });
    }
  });

  it("stops after MAX_REDIRECTS", async () => {
    const map: Record<string, Fake> = {};
    for (let i = 0; i < 10; i++) map[`https://maps.app.goo.gl/${i}`] = redirect(`https://maps.app.goo.gl/${i + 1}`);
    const { impl, calls } = fakeFetch(map);
    expect(await resolveMapLink("https://maps.app.goo.gl/0", impl)).toEqual({ ok: false, error: "too_many_redirects" });
    expect(calls.length).toBe(5);
  });

  it("reports unreachable on network error or non-redirect", async () => {
    const a = fakeFetch({ "https://maps.app.goo.gl/x": new Error("ECONNRESET") });
    expect(await resolveMapLink("https://maps.app.goo.gl/x", a.impl)).toEqual({ ok: false, error: "unreachable" });
    const b = fakeFetch({ "https://maps.app.goo.gl/x": () => new Response("<html>", { status: 200 }) });
    expect(await resolveMapLink("https://maps.app.goo.gl/x", b.impl)).toEqual({ ok: false, error: "unreachable" });
  });

  it("passes text-only results through for geocoding", async () => {
    const { impl } = fakeFetch({
      "https://maps.app.goo.gl/t": redirect("https://www.google.com/maps/place/Cubbon+Park/data=!4m2"),
    });
    expect(await resolveMapLink("https://maps.app.goo.gl/t", impl)).toEqual({
      ok: true,
      result: { kind: "text", query: "Cubbon Park" },
    });
  });

  it("rejects non-maps input", async () => {
    expect(await resolveMapLink("https://example.com")).toEqual({ ok: false, error: "not_google_maps" });
    expect(await resolveMapLink("")).toEqual({ ok: false, error: "not_a_url" });
  });
});
