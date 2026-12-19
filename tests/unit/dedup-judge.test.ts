import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { judgeDuplicate, sanitizeDedup } from "@/server/pipeline/dedup-judge";
import { messagesHandler, testClient, type CapturedRequest } from "../helpers/anthropic-mock";

const candidates = [
  { id: "a1", summary_en: "Pothole near bus stop on 100 Feet Road", distance_m: 12, age_days: 2 },
  { id: "b2", summary_en: "Pothole outside the petrol bunk", distance_m: 38, age_days: 5 },
];

describe("sanitizeDedup", () => {
  it("keeps a valid match", () => {
    expect(
      sanitizeDedup({ is_duplicate: true, matched_report_id: "a1", reason: "same" }, candidates).matched_report_id,
    ).toBe("a1");
  });
  it("drops hallucinated ids", () => {
    expect(sanitizeDedup({ is_duplicate: true, matched_report_id: "zzz", reason: "same" }, candidates)).toMatchObject({
      is_duplicate: false,
      matched_report_id: null,
    });
  });
  it("normalises id when not duplicate", () => {
    expect(
      sanitizeDedup({ is_duplicate: false, matched_report_id: "a1", reason: "different" }, candidates)
        .matched_report_id,
    ).toBeNull();
  });
});

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("judgeDuplicate", () => {
  it("skips Claude entirely with no candidates", async () => {
    expect((await judgeDuplicate("x", [], testClient())).is_duplicate).toBe(false);
  });

  it("asks the fast model at low effort with at most 5 candidates", async () => {
    const captured: CapturedRequest[] = [];
    server.use(messagesHandler([{ is_duplicate: true, matched_report_id: "a1", reason: "same pothole" }], captured));
    const many = Array.from({ length: 8 }, (_, i) => ({ ...candidates[0], id: `c${i}` }));
    const v = await judgeDuplicate("Deep pothole by 100ft road bus stop", [candidates[0], ...many], testClient());
    expect(v).toMatchObject({ is_duplicate: true, matched_report_id: "a1" });
    expect(captured[0].body.model).toBe("claude-haiku-5-5");
    expect(captured[0].body.output_config).toMatchObject({ effort: "low" });
    expect((String(captured[0].body.messages[0].content).match(/<candidate /g) ?? []).length).toBe(5);
  });
});
