import { ObjectId } from "mongodb";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as fixedPOST } from "@/app/api/reports/[id]/fixed/route";
import { collections } from "@/server/db/collections";
import { ensureIndexes } from "@/server/db/indexes";
import { voteFixed } from "@/server/reports/fixed";
import { getPublicReport, listOwnReports, privacySafe } from "@/server/reports/public";
import { reportDoc } from "../helpers/reports";
import { makeRequest } from "../helpers/request";
import { testDb } from "../setup/mongo";

vi.mock("@/server/http/user", () => ({ currentUserId: async () => null }));

const db = () => testDb();
const c = () => collections(db());
beforeAll(async () => {
  await ensureIndexes(db());
});
beforeEach(async () => {
  await Promise.all([c().reports.deleteMany({}), c().confirmations.deleteMany({}), c().settings.deleteMany({})]);
});

describe("getPublicReport", () => {
  it("exposes no fingerprint, user id, idempotency key or raw text", async () => {
    const doc = reportDoc({ user_id: "user_1", idempotency_key: "k-1", raw_description: "my name is Ravi" });
    await c().reports.insertOne(doc);
    const r = await getPublicReport(db(), doc._id!.toHexString());
    const json = JSON.stringify(r);
    for (const secret of [doc.reporter_fingerprint, "user_1", "k-1", "Ravi"]) expect(json).not.toContain(secret);
    expect(r).toMatchObject({ status: "published", issue_type: "pothole", confirmation_count: 1 });
  });

  it("hides rejected reports and bad ids", async () => {
    const doc = reportDoc({ status: "rejected" });
    await c().reports.insertOne(doc);
    expect(await getPublicReport(db(), doc._id!.toHexString())).toBeNull();
    expect(await getPublicReport(db(), "not-an-id")).toBeNull();
    expect(await getPublicReport(db(), new ObjectId().toHexString())).toBeNull();
  });

  it("pixelates faces when the AI flagged privacy, and shows flagged videos as a still", async () => {
    const doc = reportDoc({
      privacy_warning: true,
      media: [
        { url: "https://res.cloudinary.com/d/image/upload/f_auto,q_auto/a", public_id: "a", type: "image" },
        {
          url: "https://res.cloudinary.com/d/video/upload/f_auto/v",
          public_id: "v",
          type: "video",
          keyframe_url: "https://res.cloudinary.com/d/video/upload/so_auto,f_jpg/v.jpg",
        },
      ],
    });
    await c().reports.insertOne(doc);
    const r = await getPublicReport(db(), doc._id!.toHexString());
    expect(r!.media.every((m) => m.url.includes("e_pixelate_faces") && m.type === "image")).toBe(true);
    expect(privacySafe("https://res.cloudinary.com/d/image/upload/x")).toBe(
      "https://res.cloudinary.com/d/image/upload/e_pixelate_faces:16/x",
    );
  });
});

describe("listOwnReports", () => {
  it("lists only the user's reports, newest first, including rejections with their reason", async () => {
    const t = Date.now();
    await c().reports.insertMany([
      reportDoc({ user_id: "u1", created_at: new Date(t - 1000), summary_en: "older" }),
      reportDoc({ user_id: "u1", created_at: new Date(t), status: "rejected", reject_reason: "Not a civic issue" }),
      reportDoc({ user_id: "u2" }),
    ]);
    const list = await listOwnReports(db(), "u1");
    expect(list.map((r) => r.status)).toEqual(["rejected", "published"]);
    expect(list[0].reject_reason).toBe("Not a civic issue");
    expect(JSON.stringify(list)).not.toContain("fp-");
  });
});

describe("voteFixed", () => {
  it("resolves after 3 different people, ignoring repeat votes", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    const id = doc._id!;
    expect(await voteFixed(db(), id, { fingerprint: "a", user_id: null }, 3)).toEqual({
      outcome: "counted",
      fixed_count: 1,
      resolved: false,
    });
    expect((await voteFixed(db(), id, { fingerprint: "a", user_id: null }, 3)).outcome).toBe("already_voted");
    await voteFixed(db(), id, { fingerprint: "b", user_id: null }, 3);
    expect(await voteFixed(db(), id, { fingerprint: "c", user_id: null }, 3)).toMatchObject({ resolved: true });
    const after = await c().reports.findOne({ _id: id });
    expect(after).toMatchObject({ status: "resolved", fixed_count: 3 });
    expect(after?.resolved_at).toBeInstanceOf(Date);
    // Resolved reports drop out of dedup, so a new report at the spot starts fresh.
    expect((await voteFixed(db(), id, { fingerprint: "d", user_id: null }, 3)).outcome).toBe("already_voted");
  });

  it("concurrent votes resolve exactly once", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    await Promise.all(
      ["a", "b", "c", "d", "e"].map((f) => voteFixed(db(), doc._id!, { fingerprint: f, user_id: null }, 3)),
    );
    const after = await c().reports.findOne({ _id: doc._id });
    expect(after?.status).toBe("resolved");
    expect(after?.fixed_count).toBeGreaterThanOrEqual(3);
  });

  it("can't vote on rejected reports", async () => {
    const doc = reportDoc({ status: "rejected" });
    await c().reports.insertOne(doc);
    expect((await voteFixed(db(), doc._id!, { fingerprint: "a", user_id: null }, 3)).outcome).toBe("not_open");
  });
});

describe("POST /api/reports/:id/fixed", () => {
  const vote = (id: string, ip = "203.0.113.50") =>
    fixedPOST(makeRequest(`/api/reports/${id}/fixed`, { method: "POST", ip }), { params: Promise.resolve({ id }) });

  it("counts a vote and 404s unknown or malformed ids", async () => {
    const doc = reportDoc();
    await c().reports.insertOne(doc);
    const res = await vote(doc._id!.toHexString());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ outcome: "counted", fixed_count: 1 });
    expect((await vote("zzz")).status).toBe(404);
    expect((await vote(new ObjectId().toHexString())).status).toBe(404);
  });
});
