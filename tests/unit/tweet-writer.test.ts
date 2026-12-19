import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { writeTweet } from "@/server/pipeline/tweet-writer";
import { tweetLength } from "@/server/pipeline/tweet-guards";
import { messagesHandler, testClient, type CapturedRequest } from "../helpers/anthropic-mock";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const input = {
  summary_en: "Large water-filled pothole near the bus stop on 100 Feet Road.",
  issue_label: "Pothole",
  locality: "100 Feet Road, Indiranagar",
  severity: 4,
  description: "huge gaddha near bus stop, call 9845012345",
  recentPosts: ["The streetlight outside Jayanagar 4th Block metro has been dark all evening, could someone check?"],
};
const handles = ["@BCCCofficial", "@GBA_office"];
const good =
  "There's a deep, water-filled pothole right by the bus stop on 100 Feet Road. Bikes are swerving around it. Could someone patch it soon?";

describe("writeTweet", () => {
  it("writes with the writer model, server-side fallback, and appends handles", async () => {
    const captured: CapturedRequest[] = [];
    server.use(messagesHandler([{ post: good }], captured));
    const t = await writeTweet(input, handles, testClient());

    expect(t.text).toBe(`${good}\n\n@BCCCofficial @GBA_office`);
    expect(t.attempts).toBe(1);
    expect(tweetLength(t.text)).toBeLessThanOrEqual(280);

    const req = captured[0];
    expect(req.body.model).toBe("claude-sonnet-5-5");
    expect(req.body.fallbacks).toBe("default");
    expect(req.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    const userText = (req.body.messages[0].content as string) ?? "";
    expect(JSON.stringify(req.body.messages)).not.toContain("9845012345");
    expect(String(userText)).toContain("<recent_posts_to_avoid_repeating>");
  });

  it("regenerates when the draft uses a template prefix", async () => {
    const captured: CapturedRequest[] = [];
    server.use(
      messagesHandler([{ post: "POTHOLE ALERT! Location: Indiranagar. Please fix." }, { post: good }], captured),
    );
    const t = await writeTweet(input, handles, testClient());
    expect(t.attempts).toBe(2);
    expect(t.body).toBe(good);
    expect(JSON.stringify(captured[1].body.messages)).toContain("template prefix");
  });

  it("regenerates when too similar to a recent post", async () => {
    const recent = good;
    server.use(
      messagesHandler([
        { post: good },
        {
          post: "Water-filled pothole beside the 100 Feet Road bus stop is getting worse, hoping it's fixed before the rains.",
        },
      ]),
    );
    const t = await writeTweet({ ...input, recentPosts: [recent] }, handles, testClient());
    expect(t.attempts).toBe(2);
  });

  it("cleans URLs/mentions from an otherwise fine draft without regenerating", async () => {
    server.use(messagesHandler([{ post: `${good} @GBA_office https://bit.ly/x` }]));
    const t = await writeTweet(input, handles, testClient());
    expect(t.attempts).toBe(1);
    expect(t.body).not.toMatch(/@|https?:/);
    expect(t.violations).toEqual(expect.arrayContaining(["url", "mention"]));
  });

  it("falls back to a fact-only sentence after 3 bad drafts", async () => {
    server.use(messagesHandler([{ post: "ALERT: pothole" }]));
    const t = await writeTweet(input, handles, testClient());
    expect(t.attempts).toBe(3);
    expect(t.body).toBe(
      "Large water-filled pothole near the bus stop on 100 Feet Road. Could someone please take a look?",
    );
    expect(t.violations).toContain("fallback");
  });

  it("survives a refusal by falling back", async () => {
    server.use(messagesHandler([{ refusal: true }]));
    const t = await writeTweet(input, handles, testClient());
    expect(t.violations).toContain("fallback");
  });
});
