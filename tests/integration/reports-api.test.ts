import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/reports/route";
import { collections } from "@/server/db/collections";
import { seedAll } from "@/server/db/seed/seed";
import { setSubmitDeps } from "@/server/pipeline/submit-deps";
import { ClaudeUnavailableError } from "@/server/services/claude/client";
import { makeRequest } from "../helpers/request";
import { body, fakeDeps } from "../helpers/submit-fakes";
import { testDb } from "../setup/mongo";

const userId = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/server/http/user", () => ({ currentUserId: async () => userId.value }));

let fakes: ReturnType<typeof fakeDeps>;
beforeAll(async () => {
  await seedAll(testDb());
  fakes = fakeDeps(testDb());
  setSubmitDeps(() => fakes.deps);
});
afterAll(() => setSubmitDeps(null));

const post = (b: unknown, ip: string) => POST(makeRequest("/api/reports", { method: "POST", body: b, ip }));

describe("POST /api/reports", () => {
  it("queues a valid report, links the signed-in user and sets the device cookie", async () => {
    userId.value = "user_abc";
    const res = await post(body(), "198.51.100.1");
    userId.value = null;
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.outcome).toBe("queued");
    expect(res.headers.get("set-cookie")).toMatch(/p2a_did=/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const doc = await collections(testDb()).reports.findOne({ _id: { $exists: true }, user_id: "user_abc" });
    expect(doc?.reporter_fingerprint).toMatch(/^[0-9a-f]{32}$/);
  });

  it.each([
    null,
    "nope",
    { ...body(), description: "short" },
    { ...body(), media: [] },
    { ...body(), idempotency_key: "1" },
  ])("400s on invalid body %#", async (b) => {
    expect((await post(b, "198.51.100.2")).status).toBe(400);
  });

  it("422s outside Bengaluru with the PRD message", async () => {
    const res = await post(body({ lng: 77.0, lat: 28.6 }), "198.51.100.3");
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toBe("Pin2Action is currently live only for Bengaluru");
  });

  it("503s with retry-after when the AI is down", async () => {
    fakes.gate.mockRejectedValueOnce(new ClaudeUnavailableError("overloaded"));
    const res = await post(body({ lat: 12.99 }), "198.51.100.4");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
    expect((await res.json()).error.code).toBe("ai_unavailable");
  });

  it("rate limits: the 6th submission in an hour from one IP gets 429", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await post(body({ lat: 12.96 + i * 0.002 }), "198.51.100.9")).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});
