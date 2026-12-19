import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHUNK_BYTES, createXClient, XApiError } from "@/server/services/x/client";
import { dryRunPublisher, livePublisher, UnsafePostError } from "@/server/services/x/publisher";

const keys = { consumerKey: "ck", consumerSecret: "cs", token: "t", tokenSecret: "ts" };
const log: string[] = [];
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  log.length = 0;
});
afterAll(() => server.close());

const noSleep = async () => {};
const API = "https://api.x.com/2";

function uploadHandlers(opts: { processing?: ("pending" | "in_progress" | "succeeded" | "failed")[] } = {}) {
  const states = [...(opts.processing ?? [])];
  return [
    http.post(`${API}/media/upload/initialize`, async ({ request }) => {
      expect(request.headers.get("authorization")).toMatch(/^OAuth /);
      log.push(`init ${JSON.stringify(await request.json())}`);
      return HttpResponse.json({ data: { id: "m1", media_key: "7_m1", expires_after_secs: 86400 } });
    }),
    http.post(`${API}/media/upload/m1/append`, async ({ request }) => {
      const form = await request.formData();
      const media = form.get("media") as Blob;
      log.push(`append ${form.get("segment_index")} ${media.size}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${API}/media/upload/m1/finalize`, () => {
      log.push("finalize");
      const s = states.shift();
      return HttpResponse.json({
        data: { id: "m1", ...(s ? { processing_info: { state: s, check_after_secs: 1 } } : {}) },
      });
    }),
    http.get(`${API}/media/upload`, ({ request }) => {
      const u = new URL(request.url);
      log.push(`status ${u.searchParams.get("command")} ${u.searchParams.get("media_id")}`);
      return HttpResponse.json({ data: { id: "m1", processing_info: { state: states.shift() ?? "succeeded" } } });
    }),
  ];
}

describe("X client — chunked media upload", () => {
  it("image: initialize → one append → finalize", async () => {
    server.use(...uploadHandlers());
    const x = createXClient(keys, { sleep: noSleep });
    expect(await x.uploadMedia(new Uint8Array(1000), "image/jpeg", "tweet_image")).toBe("m1");
    expect(log).toEqual([
      'init {"media_type":"image/jpeg","total_bytes":1000,"media_category":"tweet_image"}',
      "append 0 1000",
      "finalize",
    ]);
  });

  it("video: splits into 4 MB segments and polls STATUS until processing succeeds", async () => {
    server.use(...uploadHandlers({ processing: ["pending", "in_progress", "succeeded"] }));
    const size = CHUNK_BYTES * 2 + 123;
    const x = createXClient(keys, { sleep: noSleep });
    await x.uploadMedia(new Uint8Array(size), "video/mp4", "tweet_video");
    expect(log).toEqual([
      `init {"media_type":"video/mp4","total_bytes":${size},"media_category":"tweet_video"}`,
      `append 0 ${CHUNK_BYTES}`,
      `append 1 ${CHUNK_BYTES}`,
      "append 2 123",
      "finalize",
      "status STATUS m1",
      "status STATUS m1",
    ]);
  });

  it("failed processing is a permanent error", async () => {
    server.use(...uploadHandlers({ processing: ["pending", "failed"] }));
    const err = await createXClient(keys, { sleep: noSleep })
      .uploadMedia(new Uint8Array(10), "video/mp4", "tweet_video")
      .catch((e) => e);
    expect(err).toBeInstanceOf(XApiError);
    expect(err.retryable).toBe(false);
  });
});

describe("X client — posting and errors", () => {
  it("posts text, media ids and reply target as JSON", async () => {
    let sent: unknown;
    server.use(
      http.post(`${API}/tweets`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ data: { id: "1867", text: "x" } }, { status: 201 });
      }),
    );
    const r = await createXClient(keys).postTweet({ text: "hi", mediaIds: ["m1"], replyTo: "99" });
    expect(r.id).toBe("1867");
    expect(sent).toEqual({ text: "hi", media: { media_ids: ["m1"] }, reply: { in_reply_to_tweet_id: "99" } });
  });

  it("429 is retryable and carries the reset delay; 403 is not", async () => {
    const reset = Math.floor(Date.now() / 1000) + 900;
    server.use(
      http.post(`${API}/tweets`, () =>
        HttpResponse.json(
          { title: "Too Many Requests" },
          { status: 429, headers: { "x-rate-limit-reset": String(reset) } },
        ),
      ),
    );
    const e1 = await createXClient(keys)
      .postTweet({ text: "a" })
      .catch((e) => e);
    expect(e1).toMatchObject({ status: 429, retryable: true });
    expect(e1.retryAfterSec).toBeGreaterThan(800);

    server.use(http.post(`${API}/tweets`, () => HttpResponse.json({ detail: "duplicate content" }, { status: 403 })));
    expect(
      await createXClient(keys)
        .postTweet({ text: "a" })
        .catch((e) => e),
    ).toMatchObject({ status: 403, retryable: false });
  });
});

describe("publishers", () => {
  it.each([
    "See https://pin2action.in/r/1",
    "visit www.example.com",
    "details at bit.ly/xyz",
    "gba.gov.in has the form",
  ])("never sends a URL to X: %s", async (text) => {
    await expect(dryRunPublisher().post({ text })).rejects.toBeInstanceOf(UnsafePostError);
  });

  it("dry-run returns a fake id without network", async () => {
    expect((await dryRunPublisher().post({ text: "Pothole on 100 Feet Road" })).id).toMatch(/^dryrun-/);
  });

  it("live: uploads one video alone, or up to 4 images, then posts", async () => {
    server.use(
      ...uploadHandlers(),
      http.get("https://res.cloudinary.com/*", () => HttpResponse.arrayBuffer(new Uint8Array(50).buffer)),
      http.post(`${API}/tweets`, async ({ request }) => {
        log.push(`tweet ${JSON.stringify(await request.json())}`);
        return HttpResponse.json({ data: { id: "42" } });
      }),
    );
    const pub = livePublisher(createXClient(keys, { sleep: noSleep }));
    const img = (n: number) => ({ url: `https://res.cloudinary.com/d/image/upload/${n}.jpg`, kind: "image" as const });
    await pub.post({
      text: "Pothole",
      media: [img(1), { url: "https://res.cloudinary.com/d/video/upload/v.mp4", kind: "video" }, img(2)],
    });
    expect(log.filter((l) => l.startsWith("init"))).toEqual([
      'init {"media_type":"video/mp4","total_bytes":50,"media_category":"tweet_video"}',
    ]);
    log.length = 0;
    await pub.post({ text: "Garbage", media: [1, 2, 3, 4, 5].map(img) });
    expect(log.filter((l) => l.startsWith("init"))).toHaveLength(4);
    expect(log.at(-1)).toBe('tweet {"text":"Garbage","media":{"media_ids":["m1","m1","m1","m1"]}}');
  });
});
