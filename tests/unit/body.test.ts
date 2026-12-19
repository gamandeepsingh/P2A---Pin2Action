import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { readJson } from "@/server/http/body";

const req = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost/api/x", { method: "POST", body, headers });

function streamOf(...parts: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
}

describe("readJson", () => {
  it("parses a small JSON body", async () => {
    expect(await readJson(req(JSON.stringify({ a: 1 })))).toEqual({ a: 1 });
  });

  it("rejects invalid JSON and empty bodies", async () => {
    expect(await readJson(req("{nope"))).toBeUndefined();
    expect(await readJson(req(null))).toBeUndefined();
  });

  it("rejects a declared content-length over the cap without reading", async () => {
    expect(await readJson(req("{}", { "content-length": "999999" }), 100)).toBeUndefined();
  });

  it("rejects a streamed body that grows past the cap", async () => {
    const r = new NextRequest("http://localhost/api/x", {
      method: "POST",
      body: streamOf('{"a":"', "x".repeat(80), "x".repeat(80), '"}'),
      duplex: "half",
    });
    expect(await readJson(r, 100)).toBeUndefined();
  });

  it("accepts a body exactly at the cap", async () => {
    const body = JSON.stringify({ a: "x".repeat(92) });
    expect(body.length).toBe(100);
    expect(await readJson(req(body), 100)).toEqual({ a: "x".repeat(92) });
  });
});
