import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelJobAction, requeueAction, settingsAction } from "@/app/x-admin/actions";
import { purgeRejectedMedia } from "@/server/admin/purge";
import {
  AdminInputError,
  cancelJob,
  requeueRejected,
  retryJob,
  setReportStatus,
  updateSettings,
  upsertAuthority,
} from "@/server/admin/mutations";
import { collections } from "@/server/db/collections";
import { ensureIndexes } from "@/server/db/indexes";
import { getSettings } from "@/server/db/settings";
import { seedAuthorities } from "@/server/db/seed/seed";
import { enqueueJob } from "@/server/jobs/queue";
import { reportDoc } from "../helpers/reports";
import { testDb } from "../setup/mongo";

const gate = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("@/server/admin/auth", () => ({
  requireAdmin: async () => {
    if (!gate.admin) throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
    return gate.admin;
  },
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const db = () => testDb();
const c = () => collections(db());
const ACTOR = "admin@example.com";
const DAY = 86_400_000;

beforeAll(async () => {
  await ensureIndexes(db());
  await seedAuthorities(db());
});
beforeEach(async () => {
  gate.admin = null;
  await Promise.all([
    c().reports.deleteMany({}),
    c().jobs.deleteMany({}),
    c().auditLog.deleteMany({}),
    c().settings.deleteMany({}),
  ]);
});

const audits = () => c().auditLog.find().toArray();

describe("server actions refuse non-admins", () => {
  it.each([
    ["requeue", requeueAction],
    ["cancel job", cancelJobAction],
    ["settings", settingsAction],
  ] as const)("%s → 404, nothing changes", async (_n, action) => {
    const f = new FormData();
    f.set("id", "0".repeat(24));
    f.set("daily_post_cap", "99");
    await expect(action(null, f)).rejects.toThrow(/404/);
    expect(await audits()).toHaveLength(0);
    expect((await getSettings(db())).daily_post_cap).toBe(5);
  });

  it("an admin's action runs, is audited, and reports input errors politely", async () => {
    gate.admin = ACTOR;
    const f = new FormData();
    f.set("id", "not-an-id");
    expect(await cancelJobAction(null, f)).toEqual({ ok: false, message: "Invalid id" });
  });
});

describe("requeueRejected (override an auto-reject)", () => {
  it("routes, queues a publish job and audits", async () => {
    const doc = reportDoc({
      status: "rejected",
      reject_code: "low_confidence",
      reject_reason: "x",
      issue_type: "pothole",
    });
    await c().reports.insertOne(doc);
    await requeueRejected(db(), ACTOR, doc._id!.toHexString());
    const after = await c().reports.findOne({ _id: doc._id });
    expect(after).toMatchObject({ status: "queued", reject_code: null, reject_reason: null });
    expect(after?.tagged_handles[0]).toBe("@BCCCofficial");
    expect(await c().jobs.countDocuments({ type: "publish_report", "payload.report_id": doc._id!.toHexString() })).toBe(
      1,
    );
    expect(await audits()).toMatchObject([{ actor: ACTOR, action: "report.requeue", target: doc._id!.toHexString() }]);
  });

  it("refuses non-rejected or purged reports", async () => {
    const live = reportDoc({ status: "published" });
    const purged = reportDoc({ status: "rejected", media_purged_at: new Date() });
    await c().reports.insertMany([live, purged]);
    await expect(requeueRejected(db(), ACTOR, live._id!.toHexString())).rejects.toBeInstanceOf(AdminInputError);
    await expect(requeueRejected(db(), ACTOR, purged._id!.toHexString())).rejects.toThrow(/purged/);
  });
});

describe("queue controls", () => {
  it("retry revives a dead job; cancel stops a pending one", async () => {
    await enqueueJob(db(), { type: "publish_report", payload: {}, dedupe_key: "a" });
    const job = await c().jobs.findOne({ dedupe_key: "a" });
    await c().jobs.updateOne({ _id: job!._id }, { $set: { status: "dead", attempts: 5 } });
    await retryJob(db(), ACTOR, job!._id.toHexString());
    expect(await c().jobs.findOne({ _id: job!._id })).toMatchObject({ status: "pending", attempts: 0 });
    await cancelJob(db(), ACTOR, job!._id.toHexString());
    expect((await c().jobs.findOne({ _id: job!._id }))?.status).toBe("cancelled");
    await expect(cancelJob(db(), ACTOR, job!._id.toHexString())).rejects.toBeInstanceOf(AdminInputError);
    expect((await audits()).map((a) => a.action)).toEqual(["job.retry", "job.cancel"]);
  });
});

describe("authorities editor", () => {
  const base = {
    handle: "@NewWardOffice",
    name: "Ward office",
    scope_type: "ward",
    scope_id: "CENTRAL-025",
    department: "gba",
    tier: "1",
    priority: "5",
    issue_types: "pothole, streetlight",
    is_active: "true",
    verified: "false",
    notes: "",
  };

  it("creates, then updates only what changed, auditing both", async () => {
    await upsertAuthority(db(), ACTOR, base);
    expect(await c().authorities.findOne({ handle: "@NewWardOffice" })).toMatchObject({
      tier: 1,
      issue_types: ["pothole", "streetlight"],
      is_active: true,
      verified: false,
    });
    await upsertAuthority(db(), ACTOR, { ...base, verified: "on" });
    const log = await audits();
    expect(log.map((a) => a.action)).toEqual(["authority.create", "authority.update"]);
    expect(log[1].details).toEqual({ changed: { verified: true } });
  });

  it.each([
    [{ handle: "NoAt" }, /Handles look like/],
    [{ handle: "@waytoolonghandle_123" }, /Handles look like/],
    [{ issue_types: "volcano" }, /Invalid option/],
    [{ tier: "4" }, /<=3/],
  ])("rejects %j", async (patch, msg) => {
    await expect(upsertAuthority(db(), ACTOR, { ...base, ...patch })).rejects.toThrow(msg);
  });
});

describe("settings", () => {
  const form = {
    daily_post_cap: "8",
    min_confidence: "0.75",
    quiet_start: "22",
    quiet_end: "6",
    jitter_min: "5",
    jitter_max: "30",
    escalation_thresholds: "10, 5, 5",
    fixed_votes_to_resolve: "4",
    dedup_rules: { pothole: { radiusM: "60", windowDays: "21" } },
  };

  it("saves validated values that the pipeline then reads", async () => {
    await updateSettings(db(), ACTOR, form);
    const s = await getSettings(db());
    expect(s).toMatchObject({
      daily_post_cap: 8,
      min_confidence: 0.75,
      quiet_hours_ist: { start: 22, end: 6 },
      jitter_minutes: { min: 5, max: 30 },
      escalation_thresholds: [5, 10],
      fixed_votes_to_resolve: 4,
    });
    expect(s.dedup_rules.pothole).toEqual({ radiusM: 60, windowDays: 21 });
    expect(s.dedup_rules.streetlight.radiusM).toBe(40);
    expect((await audits())[0].action).toBe("settings.update");
  });

  it.each([
    [{ jitter_min: "40", jitter_max: "10" }, /Jitter/],
    [{ min_confidence: "0.1" }, /0.3/],
    [{ escalation_thresholds: "" }, /1/],
  ])("rejects %j", async (patch, msg) => {
    await expect(updateSettings(db(), ACTOR, { ...form, ...patch })).rejects.toThrow(msg);
    expect(await audits()).toHaveLength(0);
  });
});

describe("report moderation", () => {
  it("taking a report down cancels its pending post", async () => {
    const doc = reportDoc({ status: "queued" });
    await c().reports.insertOne(doc);
    const id = doc._id!.toHexString();
    await enqueueJob(db(), { type: "publish_report", payload: { report_id: id }, dedupe_key: `publish:${id}` });
    await setReportStatus(db(), ACTOR, id, "rejected");
    expect((await c().reports.findOne({ _id: doc._id }))?.status).toBe("rejected");
    expect((await c().jobs.findOne({ dedupe_key: `publish:${id}` }))?.status).toBe("cancelled");
  });

  it("resolve sets resolved_at", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    await setReportStatus(db(), ACTOR, doc._id!.toHexString(), "resolved");
    expect((await c().reports.findOne({ _id: doc._id }))?.resolved_at).toBeInstanceOf(Date);
  });
});

describe("purgeRejectedMedia", () => {
  const media = (id: string) => [{ url: `u/${id}`, public_id: `p2a/reports/2026-12/${id}`, type: "image" as const }];

  it("deletes media only for rejected reports older than 7 days", async () => {
    const now = new Date();
    const old = reportDoc({ status: "rejected", created_at: new Date(now.getTime() - 8 * DAY), media: media("old") });
    const fresh = reportDoc({
      status: "rejected",
      created_at: new Date(now.getTime() - 6 * DAY),
      media: media("fresh"),
    });
    const accepted = reportDoc({
      status: "published",
      created_at: new Date(now.getTime() - 30 * DAY),
      media: media("ok"),
    });
    await c().reports.insertMany([old, fresh, accepted]);

    const destroy = vi.fn(async () => true);
    expect(await purgeRejectedMedia(db(), { destroy }, now)).toEqual({ reports: 1, assets: 1, failed: 0 });
    expect(destroy).toHaveBeenCalledWith("p2a/reports/2026-12/old", "image");
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(await c().reports.findOne({ _id: old._id })).toMatchObject({ media: [] });
    expect((await c().reports.findOne({ _id: fresh._id }))?.media).toHaveLength(1);
    expect((await c().reports.findOne({ _id: accepted._id }))?.media).toHaveLength(1);

    // Idempotent: already purged reports are skipped next time.
    expect((await purgeRejectedMedia(db(), { destroy }, now)).reports).toBe(0);
  });

  it("leaves a report unmarked when Cloudinary fails, so the next run retries", async () => {
    const r = reportDoc({ status: "rejected", created_at: new Date(Date.now() - 10 * DAY), media: media("x") });
    await c().reports.insertOne(r);
    expect(await purgeRejectedMedia(db(), { destroy: async () => false })).toEqual({
      reports: 0,
      assets: 0,
      failed: 1,
    });
    expect((await c().reports.findOne({ _id: r._id }))?.media_purged_at).toBeUndefined();
  });
});
