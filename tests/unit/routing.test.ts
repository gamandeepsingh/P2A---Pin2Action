import { describe, expect, it } from "vitest";
import { ISSUE_TYPES } from "@/lib/issue-types";
import { CORPORATIONS } from "@/server/db/types";
import authoritiesSeed from "@/server/db/seed/authorities.json";
import {
  MAX_HANDLES,
  MIN_HANDLES,
  selectHandles,
  type RouteAuthority,
  type RouteInput,
} from "@/server/pipeline/routing";

const active = (authoritiesSeed as unknown as (RouteAuthority & { is_active: boolean })[]).filter((a) => a.is_active);
const route = (over: Partial<RouteInput>) =>
  selectHandles(active, {
    issue_type: "pothole",
    severity: 3,
    corporation: "Central",
    ward_id: "CENTRAL-025",
    ...over,
  });

describe("selectHandles — seeded authorities", () => {
  it("pothole, low severity, Central: local corporation + city body, no escalation", () => {
    const r = route({});
    expect(r.handles[0]).toBe("@BCCCofficial");
    expect(r.handles).toContain("@GBA_office");
    expect(r.handles).not.toContain("@krishnabgowda");
    expect(r.escalation[0]).toBe("@krishnabgowda");
  });

  it("severity ≥ 4 attaches Tier 3 immediately, last in the list", () => {
    const r = route({ severity: 4 });
    expect(r.handles.at(-1)).toBe("@krishnabgowda");
    expect(r.handles[0]).toBe("@BCCCofficial");
  });

  it("uses the corporation's own handle and local traffic police for a pothole in East", () => {
    const r = route({ corporation: "East", ward_id: "EAST-038", severity: 5 });
    expect(r.handles).toEqual(
      expect.arrayContaining(["@BECCUPDATES", "@GBA_office", "@krishnabgowda", "@DCPTrEastBCP"]),
    );
    expect(r.handles).toHaveLength(4);
    expect(r.unverified).toEqual(["@BECCUPDATES"]);
  });

  it("power outage goes to BESCOM, with the energy department on escalation", () => {
    const low = route({ issue_type: "power_outage", severity: 2 });
    expect(low.handles).toContain("@NammaBESCOM");
    expect(low.handles.length).toBeGreaterThanOrEqual(MIN_HANDLES);
    const high = route({ issue_type: "power_outage", severity: 5 });
    expect(high.handles).toEqual(expect.arrayContaining(["@NammaBESCOM", "@EnergyDeptGoK"]));
  });

  it("water leak goes to BWSSB", () => {
    expect(route({ issue_type: "water_leak" }).handles).toContain("@chairmanbwssb");
  });

  it("traffic hazard prefers the city traffic police for the city slot", () => {
    const r = route({ issue_type: "traffic_hazard", corporation: "West", ward_id: "WEST-001" });
    expect(r.handles[0]).toBe("@DCPTrWestBCP");
    expect(r.handles).toContain("@blrcitytraffic");
  });

  it("never tags inactive handles", () => {
    const inactive = new Set(
      (authoritiesSeed as unknown as { handle: string; is_active: boolean }[])
        .filter((a) => !a.is_active)
        .map((a) => a.handle),
    );
    for (const issue_type of ISSUE_TYPES)
      for (const corporation of CORPORATIONS)
        for (const severity of [1, 5])
          for (const h of route({ issue_type, corporation, severity }).handles) expect(inactive.has(h)).toBe(false);
  });

  it("always 2–4 unique handles for every category × corporation × severity", () => {
    for (const issue_type of ISSUE_TYPES)
      for (const corporation of CORPORATIONS)
        for (const severity of [1, 2, 3, 4, 5]) {
          const { handles } = route({ issue_type, corporation, severity, ward_id: null });
          expect(handles.length, `${issue_type}/${corporation}/${severity}`).toBeGreaterThanOrEqual(MIN_HANDLES);
          expect(handles.length).toBeLessThanOrEqual(MAX_HANDLES);
          expect(new Set(handles).size).toBe(handles.length);
        }
  });

  it("still routes when the corporation is unknown", () => {
    const r = route({ corporation: null, ward_id: null });
    expect(r.handles.length).toBeGreaterThanOrEqual(MIN_HANDLES);
    const corporationScoped = new Set(active.filter((a) => a.scope_type === "corporation").map((a) => a.handle));
    expect(r.handles.some((h) => corporationScoped.has(h))).toBe(false);
  });

  it("ward-scoped handles win for their own ward only", () => {
    const ward: RouteAuthority = {
      handle: "@WardOffice25",
      tier: 1,
      department: "ward_office",
      priority: 1,
      verified: true,
      issue_types: ["pothole"],
      scope_type: "ward",
      scope_id: "CENTRAL-025",
    };
    expect(
      selectHandles([...active, ward], {
        issue_type: "pothole",
        severity: 2,
        corporation: "Central",
        ward_id: "CENTRAL-025",
      }).handles[0],
    ).toBe("@WardOffice25");
    expect(
      selectHandles([...active, ward], {
        issue_type: "pothole",
        severity: 2,
        corporation: "Central",
        ward_id: "CENTRAL-026",
      }).handles,
    ).not.toContain("@WardOffice25");
  });
});
