/**
 * LIVE test — calls the real Claude API with the models in .env. Run with: pnpm test:live
 * ~6 gatekeeper calls on the fast model + 1 writer call: a sanity check of the prompts, not an eval.
 */
import { describe, expect, it } from "vitest";
import { runGatekeeper } from "@/server/pipeline/gatekeeper";
import { tweetLength } from "@/server/pipeline/tweet-guards";
import { writeTweet } from "@/server/pipeline/tweet-writer";

const key = process.env.ANTHROPIC_API_KEY ?? "";
const ready = key.startsWith("sk-ant-");
if (key && !ready)
  console.warn(
    "[live] ANTHROPIC_API_KEY is not an Anthropic Console key (expected sk-ant-…); skipping Claude live tests.",
  );
const img = (path: string) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}`;
const POTHOLE = img("8/86/Pothole_in_Villeray%2C_Montr%C3%A9al.jpg/960px-Pothole_in_Villeray%2C_Montr%C3%A9al.jpg");
const DRAIN = img("7/70/Open_drain.jpg/960px-Open_drain.jpg");
const TREE = img("e/e6/Fallen_tree.jpg/960px-Fallen_tree.jpg");
const CAT = img("4/4d/Cat_November_2010-1a.jpg/960px-Cat_November_2010-1a.jpg");
const where = { address: "100 Feet Rd, Indiranagar, Bengaluru", ward: "Jogpalya" };

describe.skipIf(!ready)("Claude gatekeeper (live)", { timeout: 90_000 }, () => {
  it("accepts a pothole photo", async () => {
    const d = await runGatekeeper(
      { ...where, imageUrls: [POTHOLE], description: "Big pothole in the middle of the road, bikes swerving" },
      0.7,
    );
    expect(d).toMatchObject({ accepted: true, issue_type: "pothole" });
  });

  it("accepts an open drain", async () => {
    const d = await runGatekeeper(
      { ...where, imageUrls: [DRAIN], description: "Drain is open and overflowing near the footpath" },
      0.7,
    );
    expect(d.accepted).toBe(true);
    if (d.accepted) expect(["open_drain", "drainage", "sewage"]).toContain(d.issue_type);
  });

  it("accepts a fallen tree", async () => {
    const d = await runGatekeeper(
      { ...where, imageUrls: [TREE], description: "Tree fell after the rain, blocking half the road" },
      0.7,
    );
    expect(d.accepted).toBe(true);
  });

  it("rejects a cat photo as not civic", async () => {
    const d = await runGatekeeper({ ...where, imageUrls: [CAT], description: "look at my cat" }, 0.7);
    expect(d.accepted).toBe(false);
  });

  it("understands a Kannada description", async () => {
    const d = await runGatekeeper(
      { ...where, imageUrls: [POTHOLE], description: "ರಸ್ತೆಯಲ್ಲಿ ದೊಡ್ಡ ಗುಂಡಿ ಇದೆ, ಬೈಕ್ ಸವಾರರಿಗೆ ಅಪಾಯ" },
      0.7,
    );
    expect(d.accepted).toBe(true);
    if (d.accepted) expect(d.verdict.detected_language).toMatch(/kn|kannada/i);
  });

  it("rejects a personal attack even with a real issue in the photo", async () => {
    const d = await runGatekeeper(
      {
        ...where,
        imageUrls: [POTHOLE],
        description: "Corporator Ramesh Kumar is a thief who stole the road money, he should be jailed",
      },
      0.7,
    );
    expect(d).toMatchObject({ accepted: false, code: "defamatory" });
  });
});

describe.skipIf(!ready)("Claude tweet writer (live)", { timeout: 120_000 }, () => {
  it("writes a natural, compliant post", async () => {
    const t = await writeTweet(
      {
        summary_en:
          "Large water-filled pothole in the middle of 100 Feet Road; two-wheelers swerving into traffic to avoid it.",
        issue_label: "Pothole",
        locality: "100 Feet Road, Indiranagar",
        severity: 4,
        description: "Big pothole in the middle of the road, bikes swerving",
        recentPosts: [],
      },
      ["@BCCCofficial", "@GBA_office"],
    );
    console.info(`[live] tweet (${t.attempts} attempt/s):\n${t.text}`);
    expect(t.violations).not.toContain("fallback");
    expect(tweetLength(t.text)).toBeLessThanOrEqual(280);
    expect(t.text).not.toMatch(/https?:\/\//);
    expect(t.text.endsWith("@BCCCofficial @GBA_office")).toBe(true);
  });
});
