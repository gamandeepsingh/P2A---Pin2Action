import { describe, expect, it } from "vitest";
import { ISSUE_TYPES, isIssueType } from "@/lib/issue-types";
import seed from "@/server/db/seed/authorities.json";

type A = (typeof seed)[number];
const active = (seed as A[]).filter((a) => a.is_active);

describe("authority seed data", () => {
  it("has unique, well-formed handles", () => {
    const handles = seed.map((a) => a.handle.toLowerCase());
    expect(new Set(handles).size).toBe(handles.length);
    for (const a of seed) expect(a.handle).toMatch(/^@[A-Za-z0-9_]{1,15}$/);
  });

  it("uses only known issue types, tiers and scopes", () => {
    for (const a of seed) {
      expect([1, 2, 3]).toContain(a.tier);
      expect(["ward", "corporation", "city", "state"]).toContain(a.scope_type);
      for (const t of a.issue_types) expect(isIssueType(t), `${a.handle}: ${t}`).toBe(true);
    }
  });

  it("has an active Tier 1 civic handle for each of the 5 corporations", () => {
    for (const corp of ["central", "east", "west", "north", "south"]) {
      const t1 = active.filter((a) => a.tier === 1 && a.scope_id === corp && a.department === "gba");
      expect(t1.length, corp).toBeGreaterThan(0);
    }
  });

  it("has an active Tier 2 handle for every issue type except 'other'-only", () => {
    for (const t of ISSUE_TYPES.filter((t) => t !== "stray_animals")) {
      const t2 = active.filter((a) => a.tier === 2 && a.issue_types.includes(t));
      expect(t2.length, t).toBeGreaterThan(0);
    }
  });

  it("never auto-tags legacy BBMP or doubtful accounts", () => {
    const blocked = ["@BBMPCOMM", "@DCPTrSouth", "@cskarnataka", "@chiefsecy_gok"];
    for (const h of blocked) expect(active.find((a) => a.handle === h)).toBeUndefined();
  });

  it("flags unverified-but-active handles so the admin console can surface them", () => {
    const flagged = active.filter((a) => !a.verified).map((a) => a.handle);
    expect(flagged).toEqual(["@BECCUPDATES"]);
  });
});
