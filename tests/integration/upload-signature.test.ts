import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/upload-signature/route";
import { ensureIndexes } from "@/server/db/indexes";
import { makeRequest } from "../helpers/request";
import { testDb } from "../setup/mongo";

const MB = 1024 * 1024;
const post = (body: unknown, ip = "192.0.2.1") =>
  POST(makeRequest("/api/upload-signature", { method: "POST", body, ip }));

describe("POST /api/upload-signature", () => {
  it("signs a valid photo", async () => {
    await ensureIndexes(testDb());
    const res = await post({ mime: "image/jpeg", bytes: 2 * MB });
    expect(res.status).toBe(200);
    const t = await res.json();
    expect(t).toMatchObject({ cloud_name: "test-cloud", resource_type: "image" });
    expect(t.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify(t)).not.toContain("test-cloudinary-secret");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    [{ mime: "image/jpeg", bytes: 12 * MB }, /under 10 MB/],
    [{ mime: "video/mp4", bytes: 5 * MB, duration: 31 }, /30 seconds/],
    [{ mime: "video/mp4", bytes: 5 * MB }, /video length/],
    [{ mime: "application/x-msdownload", bytes: MB }, /supported/],
  ])("refuses to sign %j", async (body, msg) => {
    const res = await post(body, "192.0.2.2");
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toMatch(msg);
  });

  it("400s on garbage", async () => {
    expect((await post({ mime: "image/jpeg", bytes: -1 }, "192.0.2.3")).status).toBe(400);
  });

  it("rate limits signatures (20/hour/IP)", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await post({ mime: "image/png", bytes: MB }, "192.0.2.9")).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
