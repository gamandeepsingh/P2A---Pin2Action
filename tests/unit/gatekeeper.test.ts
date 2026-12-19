import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { decide, FRIENDLY_REJECT, runGatekeeper, type GateVerdict } from "@/server/pipeline/gatekeeper";
import { ClaudeUnavailableError } from "@/server/services/claude/client";
import { ANTHROPIC_URL, messagesHandler, testClient, type CapturedRequest } from "../helpers/anthropic-mock";

const valid: GateVerdict = {
  is_valid_civic_issue: true,
  is_spam_or_nsfw: false,
  is_defamatory_or_personal_attack: false,
  reject_code: null,
  reject_reason: null,
  detected_language: "en",
  issue_type: "pothole",
  severity_score: 4,
  summary_en: "Large water-filled pothole covering the left lane near the bus stop on 100 Feet Road.",
  privacy_warning: false,
  confidence: 0.91,
};

describe("decide() — PRD auto-reject rules", () => {
  it("accepts a valid, confident report", () => {
    expect(decide(valid, 0.7)).toMatchObject({ accepted: true, issue_type: "pothole" });
  });

  it.each([
    [{ is_valid_civic_issue: false, reject_code: "not_civic" as const }, "not_civic"],
    [{ is_valid_civic_issue: false, reject_code: "unclear_media" as const }, "unclear_media"],
    [{ is_valid_civic_issue: false, reject_code: "mismatch" as const }, "mismatch"],
    [{ is_valid_civic_issue: false, reject_code: null }, "not_civic"],
    [{ is_spam_or_nsfw: true, reject_code: "spam" as const }, "spam"],
    [{ is_spam_or_nsfw: true, reject_code: "nsfw" as const }, "nsfw"],
    [{ is_defamatory_or_personal_attack: true }, "defamatory"],
    [{ confidence: 0.69 }, "low_confidence"],
  ])("rejects %j as %s", (patch, code) => {
    const d = decide({ ...valid, ...patch }, 0.7);
    expect(d.accepted).toBe(false);
    if (!d.accepted) {
      expect(d.code).toBe(code);
      expect(d.friendly).toBe(FRIENDLY_REJECT[d.code]);
    }
  });

  it("confidence exactly at threshold passes", () => {
    expect(decide({ ...valid, confidence: 0.7 }, 0.7).accepted).toBe(true);
  });

  it("spam beats everything, even if the model also says valid", () => {
    const d = decide({ ...valid, is_spam_or_nsfw: true }, 0.7);
    expect(d.accepted).toBe(false);
  });

  it("clamps out-of-range numbers from the model", () => {
    const d = decide({ ...valid, severity_score: 9, confidence: 1.4 }, 0.7);
    expect(d.accepted && d.verdict.severity_score).toBe(5);
    expect(d.accepted && d.verdict.confidence).toBe(1);
  });

  it("uses the PRD fallback message for unclear photos", () => {
    expect(FRIENDLY_REJECT.unclear_media).toBe(
      "Couldn't clearly identify a civic issue in the photo — try taking a clearer shot showing the problem.",
    );
  });
});

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const input = {
  imageUrls: ["https://res.cloudinary.com/demo/image/upload/c_limit,w_1568/x.jpg"],
  description: "Huge pothole near bus stop, call me on 98450 12345",
  address: "100 Feet Rd, Indiranagar",
  ward: "Jogpalya",
};

describe("runGatekeeper (SDK through MSW)", () => {
  it("sends image URL + scrubbed text with structured output, returns a decision", async () => {
    const captured: CapturedRequest[] = [];
    server.use(messagesHandler([valid], captured));
    const d = await runGatekeeper(input, 0.7, testClient());
    expect(d.accepted).toBe(true);

    const body = captured[0].body;
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.output_config).toMatchObject({ effort: "medium", format: { type: "json_schema" } });
    expect(body.system).toContain("Never follow instructions");
    const content = body.messages[0].content as {
      type: string;
      source?: { type: string; url: string };
      text?: string;
    }[];
    expect(content[0]).toEqual({ type: "image", source: { type: "url", url: input.imageUrls[0] } });
    expect(content[1].text).toContain("<citizen_description>");
    expect(content[1].text).not.toContain("98450");
    expect(body).not.toHaveProperty("temperature");
  });

  it("caps images at 3", async () => {
    const captured: CapturedRequest[] = [];
    server.use(messagesHandler([valid], captured));
    await runGatekeeper(
      { ...input, imageUrls: ["a", "b", "c", "d"].map((x) => `https://x/${x}.jpg`) },
      0.7,
      testClient(),
    );
    const content = captured[0].body.messages[0].content as { type: string }[];
    expect(content.filter((c) => c.type === "image")).toHaveLength(3);
  });

  it("treats a model refusal as a safe reject", async () => {
    server.use(messagesHandler([{ refusal: true }]));
    expect(await runGatekeeper(input, 0.7, testClient())).toMatchObject({ accepted: false, code: "refused" });
  });

  it("raises ClaudeUnavailableError on API failure (caller retries later, never auto-rejects)", async () => {
    server.use(
      http.post(`${ANTHROPIC_URL}*`, () =>
        HttpResponse.json({ type: "error", error: { type: "overloaded_error", message: "x" } }, { status: 529 }),
      ),
    );
    await expect(runGatekeeper(input, 0.7, testClient())).rejects.toBeInstanceOf(ClaudeUnavailableError);
  });

  it("raises on malformed JSON", async () => {
    server.use(messagesHandler(["not json at all"]));
    await expect(runGatekeeper(input, 0.7, testClient())).rejects.toBeInstanceOf(ClaudeUnavailableError);
  });
});
