import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as cronGET } from "@/app/api/jobs/process/route";
import { collections } from "@/server/db/collections";
import { ensureIndexes } from "@/server/db/indexes";
import { DEFAULT_SETTINGS } from "@/server/db/settings";
import { seedAuthorities } from "@/server/db/seed/seed";
import { escalationReplyHandler, escalationText, publishReportHandler, type HandlerDeps } from "@/server/jobs/handlers";
import { enqueueJob } from "@/server/jobs/queue";
import { claimJob, LEASE_MS, processJobs, settleJob } from "@/server/jobs/runner";
import { ClaudeUnavailableError } from "@/server/services/claude/client";
import { cloudinaryUrls } from "@/server/services/cloudinary/urls";
import { XApiError } from "@/server/services/x/client";
import { dryRunPublisher, type Publisher } from "@/server/services/x/publisher";
import { reportDoc } from "../helpers/reports";
import { makeRequest } from "../helpers/request";
import { testDb } from "../setup/mongo";

const db = () => testDb();
const c = () => collections(db());
/** Noon IST on a weekday — outside quiet hours. */
const NOON = new Date("2026-12-21T12:00:00+05:30");
const NIGHT = new Date("2026-12-21T23:30:00+05:30");

beforeAll(async () => {
  await ensureIndexes(db());
  await seedAuthorities(db());
});
beforeEach(async () => {
  await Promise.all([c().reports.deleteMany({}), c().jobs.deleteMany({}), c().settings.deleteMany({})]);
});

const writer = vi.fn<HandlerDeps["writeTweet"]>(async (input, handles) => ({
  body: `There's a ${input.issue_label.toLowerCase()} near ${input.locality} that needs fixing.`,
  text: `There's a ${input.issue_label.toLowerCase()} near ${input.locality} that needs fixing.\n\n${handles.join(" ")}`,
  attempts: 1,
  violations: [],
  promptVersion: "writer-v1",
}));

function deps(over: Partial<HandlerDeps> = {}): HandlerDeps {
  return {
    db: db(),
    publisher: dryRunPublisher(),
    writeTweet: writer,
    urls: cloudinaryUrls("demo"),
    random: () => 0,
    ...over,
  };
}

async function queuedReport(over: Parameters<typeof reportDoc>[0] = {}) {
  const doc = reportDoc({
    status: "queued",
    tagged_handles: ["@BCCCofficial", "@GBA_office"],
    formatted_address: "100 Feet Rd, Indiranagar, Bengaluru",
    ...over,
  });
  await c().reports.insertOne(doc);
  await enqueueJob(
    db(),
    { type: "publish_report", payload: { report_id: doc._id!.toHexString() }, dedupe_key: `publish:${doc._id}` },
    new Date(NOON.getTime() - 60_000),
  );
  return doc;
}

describe("job runner", () => {
  it("two workers racing for one job: exactly one wins", async () => {
    await enqueueJob(db(), { type: "publish_report", payload: {}, dedupe_key: "race" }, new Date(NOON.getTime() - 1));
    const claims = await Promise.all(Array.from({ length: 8 }, (_, i) => claimJob(db(), `w${i}`, NOON)));
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("an expired lease (crashed worker) can be reclaimed; a live one can't", async () => {
    await enqueueJob(db(), { type: "publish_report", payload: {}, dedupe_key: "lease" }, new Date(NOON.getTime() - 1));
    const first = await claimJob(db(), "w1", NOON);
    expect(await claimJob(db(), "w2", new Date(NOON.getTime() + LEASE_MS - 1000))).toBeNull();
    const again = await claimJob(db(), "w2", new Date(NOON.getTime() + LEASE_MS + 1000));
    expect(again?._id).toEqual(first?._id);
    // The crashed worker's late settle is ignored — it no longer holds the lease.
    await settleJob(db(), first!, "w1", { kind: "done" });
    expect((await c().jobs.findOne({ _id: first!._id }))?.status).toBe("running");
  });

  it("retries with backoff, then dead-letters after max attempts", async () => {
    await enqueueJob(db(), { type: "publish_report", payload: {}, dedupe_key: "flaky", max_attempts: 3 }, new Date(0));
    let t = NOON.getTime();
    const failing = { publish_report: async () => ({ kind: "retry" as const, error: "boom" }) };
    for (let i = 0; i < 3; i++) {
      await processJobs(db(), failing, { workerId: "w", clock: () => new Date(t) });
      t += 2 * 3_600_000;
    }
    const job = await c().jobs.findOne({ dedupe_key: "flaky" });
    expect(job).toMatchObject({ status: "dead", attempts: 3, last_error: "boom" });
  });

  it("a deferral doesn't use up an attempt", async () => {
    await enqueueJob(db(), { type: "publish_report", payload: {}, dedupe_key: "later" }, new Date(0));
    const until = new Date(NOON.getTime() + 3_600_000);
    await processJobs(
      db(),
      { publish_report: async () => ({ kind: "deferred", until, note: "quiet" }) },
      { workerId: "w", clock: () => NOON },
    );
    expect(await c().jobs.findOne({ dedupe_key: "later" })).toMatchObject({
      status: "pending",
      attempts: 0,
      run_after: until,
    });
  });

  it("a throwing handler becomes a retry, unknown types go dead", async () => {
    await enqueueJob(db(), { type: "publish_report", payload: {}, dedupe_key: "throws" }, new Date(0));
    await enqueueJob(db(), { type: "purge_rejected_media", payload: {}, dedupe_key: "nohandler" }, new Date(0));
    const s = await processJobs(
      db(),
      {
        publish_report: async () => {
          throw new Error("kaboom");
        },
      },
      { workerId: "w", clock: () => NOON },
    );
    expect(s.outcomes.map((o) => o.outcome).sort()).toEqual(["dead", "retry"]);
  });
});

describe("publish_report", () => {
  const run = (d = deps(), at = NOON) =>
    processJobs(db(), { publish_report: publishReportHandler(d) }, { workerId: "w", clock: () => at });

  it("dry-run: writes the post, marks it published (dry-run) with handles at the end", async () => {
    const doc = await queuedReport();
    const s = await run();
    expect(s.outcomes[0]).toMatchObject({ outcome: "done", note: "dry-run" });
    const after = await c().reports.findOne({ _id: doc._id });
    expect(after).toMatchObject({ status: "published", x_dry_run: true, published_at: NOON });
    expect(after?.x_tweet_id).toMatch(/^dryrun-/);
    expect(after?.x_post_text).toMatch(/\n\n@BCCCofficial @GBA_office$/);
    expect(writer.mock.lastCall?.[0]).toMatchObject({ issue_label: "Pothole", locality: "100 Feet Rd, Indiranagar" });
  });

  it("passes recent posts to the writer so it avoids repeating itself", async () => {
    await c().reports.insertOne(
      reportDoc({ x_post_text: "Earlier post about a drain", published_at: new Date(NOON.getTime() - 3_600_000) }),
    );
    await queuedReport();
    await run();
    expect(writer.mock.lastCall?.[0].recentPosts).toContain("Earlier post about a drain");
  });

  it("waits out quiet hours (23:30 IST → after 07:00 IST)", async () => {
    const doc = await queuedReport();
    await run(deps(), NIGHT);
    expect((await c().reports.findOne({ _id: doc._id }))?.status).toBe("queued");
    const job = await c().jobs.findOne({});
    expect(job?.status).toBe("pending");
    expect(job!.run_after.getTime()).toBeGreaterThanOrEqual(new Date("2026-12-22T07:03:00+05:30").getTime());
  });

  it("enforces the daily cap", async () => {
    await c().settings.insertOne({ ...DEFAULT_SETTINGS, daily_post_cap: 2, updated_at: NOON });
    await c().reports.insertMany([0, 1].map(() => reportDoc({ published_at: new Date(NOON.getTime() - 3_600_000) })));
    const doc = await queuedReport();
    const s = await run();
    expect(s.outcomes[0]).toMatchObject({ outcome: "deferred", note: "daily cap 2 reached" });
    expect((await c().reports.findOne({ _id: doc._id }))?.status).toBe("queued");
  });

  it("yesterday's posts don't count toward today's cap", async () => {
    await c().settings.insertOne({ ...DEFAULT_SETTINGS, daily_post_cap: 1, updated_at: NOON });
    await c().reports.insertOne(reportDoc({ published_at: new Date("2026-12-20T22:00:00+05:30") }));
    await queuedReport();
    expect((await run()).outcomes[0].outcome).toBe("done");
  });

  it("AI down → retry, and the report is free to post next time", async () => {
    const doc = await queuedReport();
    const s = await run(
      deps({
        writeTweet: async () => {
          throw new ClaudeUnavailableError("overloaded");
        },
      }),
    );
    expect(s.outcomes[0].outcome).toBe("retry");
    expect(await c().reports.findOne({ _id: doc._id })).toMatchObject({ status: "queued", x_post_text: null });
  });

  it("X rejects the post permanently → dead-lettered for the admin, claim released", async () => {
    const doc = await queuedReport();
    const failing: Publisher = {
      dryRun: false,
      post: async () => {
        throw new XApiError("403 duplicate", 403, false);
      },
    };
    const s = await run(deps({ publisher: failing }));
    expect(s.outcomes[0]).toMatchObject({ outcome: "dead" });
    expect(await c().reports.findOne({ _id: doc._id })).toMatchObject({ status: "queued", x_post_text: null });
  });

  it("a URL slipping through the writer is never posted", async () => {
    await queuedReport();
    const post = vi.fn();
    const leaky = vi.fn<HandlerDeps["writeTweet"]>(async (_i, h) => ({
      body: "x",
      text: `See https://evil.example ${h.join(" ")}`,
      attempts: 1,
      violations: [],
      promptVersion: "w",
    }));
    const s = await run(
      deps({
        writeTweet: leaky,
        publisher: { ...dryRunPublisher(), post: (p) => (post(p), dryRunPublisher().post(p)) },
      }),
    );
    expect(s.outcomes[0].outcome).toBe("dead");
    expect(post).toHaveBeenCalledTimes(1); // reached the guard…
    expect(await c().reports.countDocuments({ status: "published" })).toBe(0); // …and was refused
  });

  it("live: sends X-friendly media, pixelated when the AI flagged privacy", async () => {
    await queuedReport({
      privacy_warning: true,
      media: [{ url: "u", public_id: "p2a/reports/2026-12/a", type: "image" }],
    });
    const post = vi.fn<Publisher["post"]>(async () => ({ id: "1868" }));
    await run(deps({ publisher: { dryRun: false, post } }));
    const media = post.mock.lastCall![0].media!;
    expect(media[0].url).toMatch(/e_pixelate_faces:16\/c_limit,w_2048/);
    expect(await c().reports.findOne({})).toMatchObject({ status: "published", x_tweet_id: "1868", x_dry_run: false });
  });

  it("skips reports that are no longer queued", async () => {
    await queuedReport({ status: "resolved" });
    expect((await run()).outcomes[0]).toMatchObject({ outcome: "done", note: "skipped: resolved" });
  });
});

describe("escalation_reply", () => {
  const run = (d = deps(), at = NOON) =>
    processJobs(db(), { escalation_reply: escalationReplyHandler(d) }, { workerId: "w", clock: () => at });
  const enqueue = (id: string, level = 5) =>
    enqueueJob(
      db(),
      { type: "escalation_reply", payload: { report_id: id, level }, dedupe_key: `esc:${id}:${level}` },
      new Date(0),
    );

  it("waits until the original post exists", async () => {
    const doc = reportDoc({ status: "queued" });
    await c().reports.insertOne(doc);
    await enqueue(doc._id!.toHexString());
    expect((await run()).outcomes[0]).toMatchObject({ outcome: "deferred", note: "waiting for the original post" });
  });

  it("live: replies on the original thread tagging Tier 3, marks escalated", async () => {
    const doc = reportDoc({ x_tweet_id: "1868", x_dry_run: false, tagged_handles: ["@BCCCofficial", "@GBA_office"] });
    await c().reports.insertOne(doc);
    await enqueue(doc._id!.toHexString(), 10);
    const post = vi.fn<Publisher["post"]>(async () => ({ id: "1900" }));
    await run(deps({ publisher: { dryRun: false, post } }));
    const sent = post.mock.lastCall![0];
    expect(sent.replyTo).toBe("1868");
    expect(sent.text).toMatch(/^10 people have now reported this pothole near/);
    expect(sent.text).toContain("@krishnabgowda");
    expect(sent.text).toContain("@BCCCofficial");
    const after = await c().reports.findOne({ _id: doc._id });
    expect(after).toMatchObject({ status: "escalated" });
    expect(after?.escalation_replies?.[0]).toMatchObject({ level: 10, x_tweet_id: "1900", dry_run: false });
  });

  it("dry-run records the would-be reply", async () => {
    const doc = reportDoc({ x_tweet_id: "dryrun-1", x_dry_run: true });
    await c().reports.insertOne(doc);
    await enqueue(doc._id!.toHexString());
    await run();
    expect((await c().reports.findOne({ _id: doc._id }))?.escalation_replies?.[0].dry_run).toBe(true);
  });

  it("does nothing for resolved reports", async () => {
    const doc = reportDoc({ status: "resolved", x_tweet_id: "1" });
    await c().reports.insertOne(doc);
    await enqueue(doc._id!.toHexString());
    expect((await run()).outcomes[0].note).toBe("skipped: resolved");
  });

  it("reply texts stay within limits and carry no URLs", () => {
    for (let v = 0; v < 3; v++) {
      const t = escalationText(
        5,
        "Garbage blackspot",
        "Very Long Road Name Near The Big Junction",
        ["@krishnabgowda", "@BCCCofficial"],
        v,
      );
      expect(t.length).toBeLessThanOrEqual(280);
      expect(t).not.toMatch(/https?:/);
    }
  });
});

describe("GET /api/jobs/process", () => {
  it("rejects calls without the cron secret", async () => {
    expect((await cronGET(makeRequest("/api/jobs/process"))).status).toBe(401);
    expect(
      (await cronGET(makeRequest("/api/jobs/process", { headers: { authorization: "Bearer nope" } }))).status,
    ).toBe(401);
  });

  it("processes due jobs with the secret", async () => {
    const res = await cronGET(
      makeRequest("/api/jobs/process", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ processed: 0 });
  });
});
