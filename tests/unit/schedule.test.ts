import { describe, expect, it } from "vitest";
import { backoffMs } from "@/server/jobs/runner";
import { inQuietHours, istHour, nextIstHour, startOfIstDay } from "@/server/jobs/schedule";

const ist = (s: string) => new Date(`${s}+05:30`);
const q = { start: 23, end: 7 };

describe("IST scheduling", () => {
  it("reads the IST hour", () => {
    expect(istHour(ist("2026-12-19T23:30:00"))).toBe(23);
    expect(istHour(new Date("2026-12-19T18:29:00Z"))).toBe(23);
  });

  it.each([
    ["2026-12-19T22:59:00", false],
    ["2026-12-19T23:00:00", true],
    ["2026-12-20T03:00:00", true],
    ["2026-12-20T06:59:00", true],
    ["2026-12-20T07:00:00", false],
    ["2026-12-20T12:00:00", false],
  ])("quiet hours 23–7 at %s IST → %s", (t, want) => {
    expect(inQuietHours(ist(t), q)).toBe(want);
  });

  it("supports non-wrapping windows and disabled (start = end)", () => {
    expect(inQuietHours(ist("2026-12-20T14:00:00"), { start: 13, end: 15 })).toBe(true);
    expect(inQuietHours(ist("2026-12-20T03:00:00"), { start: 0, end: 0 })).toBe(false);
  });

  it("start of the IST day and the next 07:00 IST", () => {
    expect(startOfIstDay(ist("2026-12-20T03:00:00")).toISOString()).toBe(ist("2026-12-20T00:00:00").toISOString());
    expect(nextIstHour(ist("2026-12-19T23:30:00"), 7).toISOString()).toBe(ist("2026-12-20T07:00:00").toISOString());
    expect(nextIstHour(ist("2026-12-20T03:00:00"), 7).toISOString()).toBe(ist("2026-12-20T07:00:00").toISOString());
    expect(nextIstHour(ist("2026-12-20T07:00:00"), 7).toISOString()).toBe(ist("2026-12-21T07:00:00").toISOString());
  });

  it("exponential backoff with jitter, capped at an hour", () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4].map((a) => backoffMs(a, mid))).toEqual([60_000, 120_000, 240_000, 480_000]);
    expect(backoffMs(20, mid)).toBe(3_600_000);
    expect(backoffMs(1, () => 0)).toBe(48_000);
  });
});
