/**
 * LIVE test — talks to the real Cloudinary account in .env. Run with: pnpm test:live
 * Uploads a 64×48 PNG, verifies it via the Admin API, then deletes it.
 */
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createCloudinary } from "@/server/services/cloudinary";

const e = process.env;
const ready = Boolean(e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET);

describe.skipIf(!ready)("Cloudinary (live)", () => {
  it("signed upload → verify → keyframe URL → destroy", async () => {
    const c = createCloudinary({
      cloudName: e.CLOUDINARY_CLOUD_NAME!,
      apiKey: e.CLOUDINARY_API_KEY!,
      apiSecret: e.CLOUDINARY_API_SECRET!,
    });
    const ticket = c.createUploadTicket("image");
    const form = new FormData();
    form.append("file", new Blob([await readFile("tests/fixtures/tiny.png")], { type: "image/png" }), "tiny.png");
    form.append("api_key", ticket.api_key);
    form.append("signature", ticket.signature);
    for (const [k, v] of Object.entries(ticket.params)) form.append(k, v);

    const up = await fetch(ticket.upload_url, { method: "POST", body: form });
    const body = (await up.json()) as { public_id: string; error?: { message: string } };
    expect(body.error?.message).toBeUndefined();
    expect(up.status).toBe(200);
    expect(body.public_id).toBe(`${ticket.params.folder}/${ticket.params.public_id}`);

    try {
      const verified = await c.verifyAsset(body.public_id, "image");
      expect(verified).toMatchObject({ ok: true, asset: { format: "png", width: 64, height: 48 } });

      const vision = await fetch(c.urls.vision(body.public_id, "image"));
      expect(vision.status).toBe(200);
      expect(vision.headers.get("content-type")).toBe("image/jpeg");

      // tampered signature must be rejected by Cloudinary
      const bad = new FormData();
      bad.append("file", new Blob([await readFile("tests/fixtures/tiny.png")], { type: "image/png" }), "t.png");
      bad.append("api_key", ticket.api_key);
      bad.append("signature", ticket.signature);
      for (const [k, v] of Object.entries({ ...ticket.params, folder: "elsewhere" })) bad.append(k, v);
      expect((await fetch(ticket.upload_url, { method: "POST", body: bad })).status).toBe(401);
    } finally {
      expect(await c.destroy(body.public_id, "image")).toBe(true);
    }
  });
});
