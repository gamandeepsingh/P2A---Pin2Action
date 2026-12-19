import { describe, expect, it } from "vitest";
import { DEDUP_RULES, ISSUE_LABELS, ISSUE_TYPES, isIssueType } from "@/lib/issue-types";

describe("issue taxonomy", () => {
  it("has a label and dedup rule for every type", () => {
    for (const t of ISSUE_TYPES) {
      expect(ISSUE_LABELS[t]).toBeTruthy();
      expect(DEDUP_RULES[t]).toBeTruthy();
    }
  });

  it.each([
    [["pothole", "streetlight", "open_drain", "manhole"], 30, 50],
    [["garbage_blackspot", "waterlogging", "fallen_tree"], 75, 100],
    [["power_outage", "water_leak"], 300, 500],
  ] as const)("follows the PRD radius band for %j (%i–%i m)", (types, min, max) => {
    for (const t of types) {
      expect(DEDUP_RULES[t].radiusM).toBeGreaterThanOrEqual(min);
      expect(DEDUP_RULES[t].radiusM).toBeLessThanOrEqual(max);
    }
  });

  it("keeps look-back windows within 14–30 days", () => {
    for (const t of ISSUE_TYPES) {
      expect(DEDUP_RULES[t].windowDays).toBeGreaterThanOrEqual(14);
      expect(DEDUP_RULES[t].windowDays).toBeLessThanOrEqual(30);
    }
  });

  it("guards unknown values", () => {
    expect(isIssueType("pothole")).toBe(true);
    expect(isIssueType("ufo")).toBe(false);
    expect(isIssueType(undefined)).toBe(false);
  });
});
