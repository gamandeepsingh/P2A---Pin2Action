import { describe, expect, it } from "vitest";
import { ensureIndexes } from "@/server/db/indexes";
import { RATE_LIMITS, rateLimit } from "@/server/services/ratelimit";
import { testDb } from "../setup/mongo";

describe("rateLimit (Mongo fixed window)", () => {
  it("allows exactly `limit` requests per window, then blocks (PRD: 5 submissions/hour)", async () => {
    await ensureIndexes(testDb());
    const now = new Date("2026-12-19T10:15:00Z");
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-a", now));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, true, true, false]);
    expect(results[4].remaining).toBe(0);
    expect(results[0].resetAt.toISOString()).toBe("2026-12-19T11:00:00.000Z");
  });

  it("keys are independent", async () => {
    const now = new Date("2026-12-19T10:15:00Z");
    for (let i = 0; i < 5; i++) await rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-b", now);
    expect((await rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-c", now)).allowed).toBe(true);
  });

  it("resets in the next window", async () => {
    const t1 = new Date("2026-12-19T10:59:59Z");
    for (let i = 0; i < 5; i++) await rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-d", t1);
    expect((await rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-d", t1)).allowed).toBe(false);
    expect(
      (await rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-d", new Date("2026-12-19T11:00:01Z"))).allowed,
    ).toBe(true);
  });

  it("is atomic under concurrency", async () => {
    const now = new Date("2026-12-19T12:00:00Z");
    const res = await Promise.all(
      Array.from({ length: 20 }, () => rateLimit(testDb(), RATE_LIMITS.reportSubmit, "fp-e", now)),
    );
    expect(res.filter((r) => r.allowed)).toHaveLength(5);
  });
});
