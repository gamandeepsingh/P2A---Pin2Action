import { ObjectId } from "mongodb";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { distanceMeters } from "@/lib/geo/bengaluru";
import { collections } from "@/server/db/collections";
import { ensureIndexes } from "@/server/db/indexes";
import { DEFAULT_SETTINGS, getSettings } from "@/server/db/settings";
import { findDuplicate, findNearbyCandidates, mergeIntoReport, MAX_GALLERY } from "@/server/pipeline/dedup";
import type { Judge } from "@/server/pipeline/dedup";
import { MG_ROAD, northOf, reportDoc } from "../helpers/reports";
import { testDb } from "../setup/mongo";

const db = () => testDb();
const c = () => collections(db());
const point = (at: [number, number]) => ({ type: "Point" as const, coordinates: at });
const DAY = 86_400_000;

beforeAll(async () => {
  await ensureIndexes(db());
});
beforeEach(async () => {
  await Promise.all([
    c().reports.deleteMany({}),
    c().confirmations.deleteMany({}),
    c().jobs.deleteMany({}),
    c().settings.deleteMany({}),
  ]);
});

describe("Stage 1 — findNearbyCandidates", () => {
  it("helper really places points at the stated distance", () => {
    expect(distanceMeters(MG_ROAD, northOf(MG_ROAD, 49))).toBeCloseTo(49, 0);
  });

  it.each([
    ["open_drain", 50, 49, 51],
    ["pothole", 40, 39, 41],
    ["garbage_blackspot", 100, 98, 102],
    ["power_outage", 500, 495, 505],
  ] as const)("%s radius %d m: %d m matches, %d m does not", async (issue_type, _r, inside, outside) => {
    await c().reports.insertMany([
      reportDoc({ issue_type, at: northOf(MG_ROAD, inside), summary_en: "inside" }),
      reportDoc({ issue_type, at: northOf(MG_ROAD, outside), summary_en: "outside" }),
    ]);
    const found = await findNearbyCandidates(db(), { location: point(MG_ROAD), issue_type });
    expect(found.map((f) => f.summary_en)).toEqual(["inside"]);
    expect(Math.abs(found[0].distance_m - inside)).toBeLessThanOrEqual(1);
  });

  it("only matches the same category", async () => {
    await c().reports.insertOne(reportDoc({ issue_type: "streetlight", at: northOf(MG_ROAD, 5) }));
    expect(await findNearbyCandidates(db(), { location: point(MG_ROAD), issue_type: "pothole" })).toHaveLength(0);
  });

  it("respects the time window (pothole 30 days)", async () => {
    const now = new Date();
    await c().reports.insertMany([
      reportDoc({ summary_en: "29d", created_at: new Date(now.getTime() - 29 * DAY) }),
      reportDoc({ summary_en: "31d", created_at: new Date(now.getTime() - 31 * DAY) }),
    ]);
    const found = await findNearbyCandidates(db(), { location: point(MG_ROAD), issue_type: "pothole" }, undefined, now);
    expect(found.map((f) => f.summary_en)).toEqual(["29d"]);
    expect(found[0].age_days).toBe(29);
  });

  it("ignores resolved and rejected reports", async () => {
    await c().reports.insertMany([
      reportDoc({ status: "resolved", summary_en: "resolved" }),
      reportDoc({ status: "rejected", summary_en: "rejected" }),
      reportDoc({ status: "queued", summary_en: "queued" }),
      reportDoc({ status: "escalated", summary_en: "escalated" }),
    ]);
    const found = await findNearbyCandidates(db(), { location: point(MG_ROAD), issue_type: "pothole" });
    expect(found.map((f) => f.summary_en).sort()).toEqual(["escalated", "queued"]);
  });

  it("returns at most 5, nearest first, and can exclude a report", async () => {
    const docs = [1, 2, 3, 4, 5, 6, 7].map((m) => reportDoc({ at: northOf(MG_ROAD, m * 4), summary_en: `${m * 4}m` }));
    await c().reports.insertMany(docs);
    const found = await findNearbyCandidates(db(), {
      location: point(MG_ROAD),
      issue_type: "pothole",
      excludeId: docs[0]._id,
    });
    expect(found.map((f) => f.summary_en)).toEqual(["8m", "12m", "16m", "20m", "24m"]);
  });

  it("uses admin overrides from settings", async () => {
    await c().settings.insertOne({
      ...DEFAULT_SETTINGS,
      dedup_rules: { pothole: { radiusM: 200, windowDays: 7 } },
      updated_at: new Date(),
    });
    const s = await getSettings(db());
    expect(s.dedup_rules.pothole).toEqual({ radiusM: 200, windowDays: 7 });
    expect(s.dedup_rules.streetlight.radiusM).toBe(40);
    await c().reports.insertOne(reportDoc({ at: northOf(MG_ROAD, 150) }));
    expect(
      await findNearbyCandidates(db(), { location: point(MG_ROAD), issue_type: "pothole" }, s.dedup_rules.pothole),
    ).toHaveLength(1);
  });
});

describe("Stage 2 — findDuplicate", () => {
  it("never calls Claude when nothing is nearby", async () => {
    const judge = vi.fn<Judge>();
    const r = await findDuplicate(db(), { location: point(MG_ROAD), issue_type: "pothole", summary_en: "x" }, judge);
    expect(r).toEqual({ match: null, candidates: 0, verdict: null });
    expect(judge).not.toHaveBeenCalled();
  });

  it("returns the candidate Claude picked", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    const judge = vi.fn<Judge>(async (_s, cands) => ({
      is_duplicate: true,
      matched_report_id: cands[0].id,
      reason: "same",
    }));
    const r = await findDuplicate(
      db(),
      { location: point(MG_ROAD), issue_type: "pothole", summary_en: "pothole" },
      judge,
    );
    expect(r.match?._id).toEqual(doc._id);
  });

  it("treats a different-issue verdict as new", async () => {
    await c().reports.insertOne(reportDoc());
    const judge: Judge = async () => ({ is_duplicate: false, matched_report_id: null, reason: "different pothole" });
    const r = await findDuplicate(db(), { location: point(MG_ROAD), issue_type: "pothole", summary_en: "x" }, judge);
    expect(r).toMatchObject({ match: null, candidates: 1 });
  });
});

describe("mergeIntoReport", () => {
  const thresholds = [5, 10];
  const media = {
    url: "https://res.cloudinary.com/x/a.jpg",
    public_id: "p2a/reports/2026-12/a",
    type: "image" as const,
  };

  it("bumps the count, appends media and records the confirmation", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    const r = await mergeIntoReport(
      db(),
      doc._id!,
      { fingerprint: "fp-a", user_id: "user_1", media: [media] },
      thresholds,
    );
    expect(r).toEqual({ outcome: "merged", confirmation_count: 2, escalation_level: null });
    const after = await c().reports.findOne({ _id: doc._id });
    expect(after?.media).toHaveLength(1);
    expect(await c().confirmations.countDocuments({ report_id: doc._id, kind: "duplicate" })).toBe(1);
  });

  it("the same fingerprint cannot confirm twice", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    await mergeIntoReport(db(), doc._id!, { fingerprint: "fp-a", user_id: null }, thresholds);
    expect(await mergeIntoReport(db(), doc._id!, { fingerprint: "fp-a", user_id: null }, thresholds)).toEqual({
      outcome: "already_confirmed",
    });
    expect((await c().reports.findOne({ _id: doc._id }))?.confirmation_count).toBe(2);
  });

  it("the original reporter does not count again", async () => {
    const doc = reportDoc({ reporter_fingerprint: "fp-owner" });
    await c().reports.insertOne(doc);
    expect(
      (await mergeIntoReport(db(), doc._id!, { fingerprint: "fp-owner", user_id: null }, thresholds)).outcome,
    ).toBe("already_confirmed");
  });

  it("does not merge into resolved or missing reports", async () => {
    const doc = reportDoc({ status: "resolved" });
    await c().reports.insertOne(doc);
    expect((await mergeIntoReport(db(), doc._id!, { fingerprint: "x", user_id: null }, thresholds)).outcome).toBe(
      "not_open",
    );
    expect((await mergeIntoReport(db(), new ObjectId(), { fingerprint: "x", user_id: null }, thresholds)).outcome).toBe(
      "not_open",
    );
    expect(await c().confirmations.countDocuments()).toBe(0);
  });

  it("caps the gallery", async () => {
    const doc = reportDoc({ media: Array.from({ length: MAX_GALLERY - 1 }, () => media) });
    await c().reports.insertOne(doc);
    await mergeIntoReport(
      db(),
      doc._id!,
      { fingerprint: "fp-a", user_id: null, media: [media, media, media] },
      thresholds,
    );
    expect((await c().reports.findOne({ _id: doc._id }))?.media).toHaveLength(MAX_GALLERY);
  });

  it("escalates exactly once at 5 and once at 10 under concurrent confirmations", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    // 13 distinct people + 5 repeat attempts, all at once.
    const fps = [...Array.from({ length: 13 }, (_, i) => `fp-${i}`), "fp-0", "fp-1", "fp-2", "fp-3", "fp-4"];
    const results = await Promise.all(
      fps.map((fingerprint) => mergeIntoReport(db(), doc._id!, { fingerprint, user_id: null }, thresholds)),
    );

    expect(results.filter((r) => r.outcome === "merged")).toHaveLength(13);
    expect(results.filter((r) => r.outcome === "already_confirmed")).toHaveLength(5);
    const levels = results.flatMap((r) => (r.outcome === "merged" && r.escalation_level ? [r.escalation_level] : []));
    expect(levels.sort((a, b) => a - b)).toEqual([5, 10]);

    const after = await c().reports.findOne({ _id: doc._id });
    expect(after?.confirmation_count).toBe(14);
    expect(after?.escalation_levels_sent.sort((a, b) => a - b)).toEqual([5, 10]);
    const jobs = await c().jobs.find({ type: "escalation_reply" }).toArray();
    expect(jobs.map((j) => j.payload.level).sort()).toEqual([10, 5].sort());
    expect(jobs.every((j) => j.payload.report_id === doc._id!.toHexString() && j.status === "pending")).toBe(true);
  });

  it("an escalation job is never enqueued twice for the same level", async () => {
    const doc = reportDoc({ confirmation_count: 4 });
    await c().reports.insertOne(doc);
    await mergeIntoReport(db(), doc._id!, { fingerprint: "a", user_id: null }, thresholds);
    // Count drifts back (e.g. admin correction) and hits 5 again.
    await c().reports.updateOne({ _id: doc._id }, { $set: { confirmation_count: 4 } });
    const again = await mergeIntoReport(db(), doc._id!, { fingerprint: "b", user_id: null }, thresholds);
    expect(again).toMatchObject({ confirmation_count: 5, escalation_level: null });
    expect(await c().jobs.countDocuments()).toBe(1);
  });
});
