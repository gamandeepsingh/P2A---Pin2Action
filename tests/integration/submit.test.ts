import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { collections } from "@/server/db/collections";
import { seedAll } from "@/server/db/seed/seed";
import { SubmitError, submitReport } from "@/server/pipeline/submit";
import { ClaudeUnavailableError } from "@/server/services/claude/client";
import { body, fakeDeps, verdict } from "../helpers/submit-fakes";
import { testDb } from "../setup/mongo";

const db = () => testDb();
const c = () => collections(db());
const who = (fp = "fp-alice", user_id: string | null = null) => ({ fingerprint: fp, user_id });

beforeAll(async () => {
  await seedAll(db());
});
beforeEach(async () => {
  await Promise.all([c().reports.deleteMany({}), c().confirmations.deleteMany({}), c().jobs.deleteMany({})]);
});

describe("submitReport — new report", () => {
  it("stores a queued report with ward, handles and a jittered publish job", async () => {
    const { deps, gate, judge } = fakeDeps(db());
    const before = Date.now();
    const r = await submitReport(deps, body(), who("fp-alice", "user_123"));

    expect(r.outcome).toBe("queued");
    if (r.outcome !== "queued") return;
    expect(r.handles[0]).toBe("@BCCCofficial");
    expect(judge).not.toHaveBeenCalled(); // nothing nearby

    const doc = await c().reports.findOne({});
    expect(doc).toMatchObject({
      status: "queued",
      issue_type: "pothole",
      ward_id: "CENTRAL-025",
      corporation: "Central",
      confirmation_count: 1,
      user_id: "user_123",
      reporter_fingerprint: "fp-alice",
      formatted_address: "MG Road, Bengaluru 560001",
    });
    expect(doc?.media[0].url).toMatch(/^https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/f_auto,q_auto/);

    const visionUrl = gate.mock.calls[0][0].imageUrls[0];
    expect(visionUrl).toContain("c_limit,w_1568,h_1568,f_jpg");
    expect(gate.mock.calls[0][1]).toBe(0.7);

    const job = await c().jobs.findOne({ type: "publish_report" });
    expect(job?.payload.report_id).toBe(r.report_id);
    // jitter 3–25 min with random()=0.5 → 14 min
    expect(job!.run_after.getTime() - before).toBeGreaterThanOrEqual(14 * 60_000 - 1000);
    expect(job!.run_after.getTime() - before).toBeLessThanOrEqual(14 * 60_000 + 5000);
  });

  it("scrubs phone numbers before storing or sending to the AI", async () => {
    const { deps, gate } = fakeDeps(db());
    await submitReport(deps, body({ description: "Pothole near the bus stop, call me 98450 12345" }), who());
    expect(gate.mock.calls[0][0].description).not.toContain("98450");
    expect((await c().reports.findOne({}))?.raw_description).not.toContain("98450");
  });

  it("sends a video's keyframe to the AI", async () => {
    const { deps, gate } = fakeDeps(db());
    await submitReport(
      deps,
      body({ media: [{ public_id: "p2a/reports/2026-12/00000000-0000-4000-8000-000000000000", kind: "video" }] }),
      who(),
    );
    expect(gate.mock.calls[0][0].imageUrls[0]).toMatch(/video\/upload\/so_auto,.*\.jpg$/);
    expect((await c().reports.findOne({}))?.media[0].keyframe_url).toMatch(/so_auto/);
  });
});

describe("submitReport — reject branches", () => {
  it.each([
    [{ is_valid_civic_issue: false, reject_code: "not_civic" as const }, "not_civic"],
    [{ is_spam_or_nsfw: true, reject_code: "nsfw" as const }, "nsfw"],
    [{ is_defamatory_or_personal_attack: true }, "defamatory"],
    [{ confidence: 0.4 }, "low_confidence"],
  ])("%j → rejected (%s), stored for the media purge, nothing queued", async (patch, code) => {
    const { deps } = fakeDeps(db(), { verdict: verdict(patch) });
    const r = await submitReport(deps, body(), who());
    expect(r).toMatchObject({ outcome: "rejected", code });
    if (r.outcome === "rejected") expect(r.message.length).toBeGreaterThan(10);
    expect(await c().reports.countDocuments({ status: "rejected", reject_code: code })).toBe(1);
    expect(await c().jobs.countDocuments()).toBe(0);
  });

  it("refuses points outside Bengaluru before spending anything", async () => {
    const { deps, gate, verifyAsset } = fakeDeps(db());
    await expect(submitReport(deps, body({ lng: 76.6394, lat: 12.2958 }), who())).rejects.toMatchObject({
      code: "out_of_bounds",
    });
    expect(verifyAsset).not.toHaveBeenCalled();
    expect(gate).not.toHaveBeenCalled();
  });

  it("refuses media that Cloudinary can't vouch for", async () => {
    const { deps, gate, verifyAsset } = fakeDeps(db());
    verifyAsset.mockResolvedValueOnce({ ok: false, reason: "not_found" });
    const err = await submitReport(deps, body(), who()).catch((e) => e);
    expect(err).toBeInstanceOf(SubmitError);
    expect(err.code).toBe("invalid_media");
    expect(gate).not.toHaveBeenCalled();
  });

  it("stores nothing when the AI is unavailable (client retries)", async () => {
    const { deps, gate } = fakeDeps(db());
    gate.mockRejectedValueOnce(new ClaudeUnavailableError("down"));
    await expect(submitReport(deps, body(), who())).rejects.toBeInstanceOf(ClaudeUnavailableError);
    expect(await c().reports.countDocuments()).toBe(0);
  });
});

describe("submitReport — duplicates", () => {
  it("merges into the nearby open report instead of creating a new one", async () => {
    const { deps } = fakeDeps(db());
    const first = await submitReport(deps, body(), who("fp-alice"));
    const second = await submitReport(deps, body({ lat: 12.97552 }), who("fp-bob"));

    expect(second).toMatchObject({ outcome: "duplicate", confirmation_count: 2 });
    if (first.outcome === "queued" && second.outcome === "duplicate") expect(second.report_id).toBe(first.report_id);
    expect(await c().reports.countDocuments()).toBe(1);
    expect((await c().reports.findOne({}))?.media).toHaveLength(2);
    expect(await c().jobs.countDocuments({ type: "publish_report" })).toBe(1);
  });

  it("files a new report when the AI says it's a different problem", async () => {
    const { deps } = fakeDeps(db(), {
      judge: async () => ({ is_duplicate: false, matched_report_id: null, reason: "other side of road" }),
    });
    await submitReport(deps, body(), who("fp-alice"));
    expect((await submitReport(deps, body(), who("fp-bob"))).outcome).toBe("queued");
    expect(await c().reports.countDocuments()).toBe(2);
  });

  it("the same person re-reporting is still a duplicate, but doesn't add a vote", async () => {
    const { deps } = fakeDeps(db());
    await submitReport(deps, body(), who("fp-alice"));
    await submitReport(deps, body(), who("fp-bob"));
    const again = await submitReport(deps, body(), who("fp-bob"));
    expect(again).toMatchObject({ outcome: "duplicate", confirmation_count: 2 });
  });
});

describe("submitReport — idempotency", () => {
  it("replaying a key returns the first result and does no work", async () => {
    const { deps, gate } = fakeDeps(db());
    const b = body();
    const first = await submitReport(deps, b, who());
    const second = await submitReport(deps, b, who());
    expect(second).toEqual(first);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(await c().reports.countDocuments()).toBe(1);
  });

  it("two simultaneous submits with one key create one report", async () => {
    const { deps } = fakeDeps(db());
    const b = body();
    const [a, z] = await Promise.all([submitReport(deps, b, who()), submitReport(deps, b, who())]);
    expect(a).toEqual(z);
    expect(await c().reports.countDocuments()).toBe(1);
    expect(await c().jobs.countDocuments()).toBe(1);
  });

  it("replays rejections and duplicates too", async () => {
    const rej = fakeDeps(db(), { verdict: verdict({ is_spam_or_nsfw: true, reject_code: "spam" }) });
    const rb = body();
    const r1 = await submitReport(rej.deps, rb, who());
    expect(await submitReport(rej.deps, rb, who())).toEqual(r1);

    await c().reports.deleteMany({});
    const { deps } = fakeDeps(db());
    await submitReport(deps, body(), who("fp-alice"));
    const db2 = body();
    const d1 = await submitReport(deps, db2, who("fp-bob"));
    expect(d1.outcome).toBe("duplicate");
    expect(await submitReport(deps, db2, who("fp-bob"))).toEqual(d1);
  });
});
