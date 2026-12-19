import { describe, expect, it } from "vitest";
import { scrubPii } from "@/server/pipeline/pii";
import { composeTweet, enforceTweetRules, MAX_TWEET, similarity, tweetLength } from "@/server/pipeline/tweet-guards";

describe("scrubPii", () => {
  it.each([
    "call 9845012345",
    "call +91 98450 12345",
    "call +91-984-501-2345",
    "call 098450-12345",
    "landline 080 22221111",
    "mail me at ravi.k@gmail.com",
    "aadhaar 1234 5678 9012",
  ])("removes contact details: %s", (s) => {
    expect(scrubPii(s)).not.toMatch(/\d{6,}|@gmail|\d{4} \d{4} \d{4}|98450/);
  });

  it("keeps ordinary numbers like road names and pincodes", () => {
    expect(scrubPii("100 Feet Road, 12th Main, 560038")).toBe("100 Feet Road, 12th Main, 560038");
  });
});

describe("enforceTweetRules", () => {
  it("strips URLs of every shape", () => {
    for (const raw of [
      "See https://x.com/a/b now",
      "visit www.gba.gov.in today",
      "check bit.ly/abc pls",
      "go to pin2action.in/r/1",
    ]) {
      const r = enforceTweetRules(raw);
      expect(r.text).not.toMatch(/https?:|www\.|bit\.ly|\.in\//);
      expect(r.violations).toContain("url");
    }
  });

  it("de-links @mentions (handles are appended by the backend only)", () => {
    const r = enforceTweetRules("Hey @GBA_office please fix this");
    expect(r.text).toBe("Hey GBA_office please fix this");
    expect(r.violations).toContain("mention");
  });

  it("keeps at most one hashtag and one emoji", () => {
    const r = enforceTweetRules("Pothole again 😡🚧😤 #Indiranagar #Bengaluru #fixit");
    expect((r.text.match(/#/g) ?? []).length).toBe(1);
    expect(r.text).toContain("#Indiranagar");
    expect([...r.text.matchAll(/\p{Extended_Pictographic}/gu)]).toHaveLength(1);
    expect(r.violations).toEqual(expect.arrayContaining(["hashtags", "emojis"]));
  });

  it.each([
    "ALERT: pothole on MG Road",
    "🚨 POTHOLE ALERT! Location: Indiranagar",
    "COMPLAINT #123 garbage",
    "Report ID 55: drain",
    "URGENT - open manhole",
  ])("flags banned template prefix: %s", (raw) => {
    expect(enforceTweetRules(raw).violations).toContain("banned_prefix");
  });

  it("does not flag natural openings", () => {
    for (const ok of [
      "There's a deep pothole near the bus stop on 100 Feet Road.",
      "Walking past Jayanagar 4th Block today, the streetlight is still out.",
      "Alerting nobody in particular, but this drain is open.",
    ]) {
      expect(enforceTweetRules(ok).violations).not.toContain("banned_prefix");
    }
  });

  it("removes phone numbers that slipped through", () => {
    expect(enforceTweetRules("Call 9845012345 for details, the drain is open").text).not.toMatch(/\d{10}/);
  });

  it("strips wrapping quotes and collapses whitespace", () => {
    expect(enforceTweetRules('  "Big   pothole  here ."  ').text).toBe("Big pothole here.");
  });
});

describe("tweetLength (X weighting)", () => {
  it("counts Latin/Kannada as 1 per code point, CJK and emoji as 2", () => {
    expect(tweetLength("abc")).toBe(3);
    expect(tweetLength("ಗುಂಡಿ")).toBe([..."ಗುಂಡಿ"].length);
    expect(tweetLength("道路")).toBe(4);
    expect(tweetLength("👍")).toBe(2);
    expect(tweetLength("👨‍👩‍👧")).toBe(2);
  });
});

describe("composeTweet", () => {
  const handles = ["@BCCCofficial", "@GBA_office", "@krishnabgowda"];

  it("appends handles after a blank line", () => {
    expect(composeTweet("Pothole near the bus stop.", handles)).toBe(
      "Pothole near the bus stop.\n\n@BCCCofficial @GBA_office @krishnabgowda",
    );
  });

  it("never exceeds 280 and keeps all handles", () => {
    const long = "word ".repeat(120).trim();
    const t = composeTweet(long, handles);
    expect(tweetLength(t)).toBeLessThanOrEqual(MAX_TWEET);
    expect(t.endsWith(handles.join(" "))).toBe(true);
    expect(t).toContain("…");
  });
});

describe("similarity", () => {
  it("detects near-duplicates and ignores unrelated posts", () => {
    const a = "There's a deep pothole near the bus stop on 100 Feet Road, bikes keep swerving";
    expect(similarity(a, a.replace("deep", "big"))).toBeGreaterThan(0.45);
    expect(similarity(a, "Streetlight outside Jayanagar metro has been dark since evening")).toBeLessThan(0.1);
  });
});
