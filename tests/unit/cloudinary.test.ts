import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createCloudinary } from "@/server/services/cloudinary";
import { signParams } from "@/server/services/cloudinary/sign";
import { cloudinaryUrls } from "@/server/services/cloudinary/urls";

describe("signParams", () => {
  it("matches Cloudinary's documented example", () => {
    // https://cloudinary.com/documentation/authentication_signatures
    expect(
      signParams(
        { eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 },
        "abcd",
      ),
    ).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("ignores excluded and empty params", () => {
    const a = signParams({ timestamp: 1, public_id: "x" }, "s");
    expect(
      signParams({ timestamp: 1, public_id: "x", api_key: "k", file: "f", resource_type: "image", tags: "" }, "s"),
    ).toBe(a);
  });
});

describe("cloudinaryUrls", () => {
  const u = cloudinaryUrls("demo");
  const id = "p2a/reports/2026-12/0b5a3f6e-1111-4222-8333-944445555666";

  it("optimises display with f_auto,q_auto", () => {
    expect(u.display(id, "image")).toBe(
      `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_1600/${id}`,
    );
  });

  it("extracts a JPEG keyframe from videos for Claude Vision", () => {
    expect(u.vision(id, "video")).toBe(
      `https://res.cloudinary.com/demo/video/upload/so_auto,c_limit,w_1568,h_1568,f_jpg,q_auto:good/${id}.jpg`,
    );
    expect(u.vision(id, "image")).toContain("/image/upload/c_limit,w_1568,h_1568,f_jpg");
  });

  it("offers a face-pixelated variant", () => {
    expect(u.privacySafe(id, "image")).toContain("e_pixelate_faces");
  });
});

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const NOW = Date.parse("2026-12-19T10:00:00Z");
const c = createCloudinary({ cloudName: "demo", apiKey: "key", apiSecret: "secret", now: () => NOW });
const ID = "p2a/reports/2026-12/0b5a3f6e-1111-4222-8333-944445555666";
const ADMIN = `https://api.cloudinary.com/v1_1/demo/resources/:type/upload/*`;

describe("createUploadTicket", () => {
  it("locks folder, server-chosen public_id and allowed formats, and signs them", () => {
    const t = c.createUploadTicket("video");
    expect(t.upload_url).toBe("https://api.cloudinary.com/v1_1/demo/video/upload");
    expect(t.params.folder).toBe("p2a/reports/2026-12");
    expect(t.params.public_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(t.params.allowed_formats).toBe("mp4,mov");
    expect(t.params.overwrite).toBe("false");
    expect(t.params.timestamp).toBe(String(NOW / 1000));
    expect(t.signature).toBe(signParams(t.params, "secret"));
    expect(JSON.stringify(t)).not.toContain("secret");
  });

  it("gives every ticket a unique public_id", () => {
    expect(c.createUploadTicket("image").params.public_id).not.toBe(c.createUploadTicket("image").params.public_id);
  });
});

describe("verifyAsset", () => {
  const resource = (o: Record<string, unknown>) =>
    http.get(ADMIN, ({ request }) => {
      expect(request.headers.get("authorization")).toBe("Basic " + Buffer.from("key:secret").toString("base64"));
      return HttpResponse.json({ public_id: ID, resource_type: "image", format: "jpg", bytes: 1000, ...o });
    });

  it("accepts a valid asset", async () => {
    server.use(resource({ width: 800, height: 600 }));
    expect(await c.verifyAsset(ID, "image")).toMatchObject({ ok: true, asset: { bytes: 1000, width: 800 } });
  });

  it.each([
    [{ bytes: 11 * 1024 * 1024 }, "image", "too_large"],
    [{ format: "gif" }, "image", "bad_format"],
    [{ resource_type: "video", format: "mp4", duration: 45 }, "video", "too_long"],
    [{ resource_type: "video", format: "mp4" }, "video", "too_long"],
    [{ resource_type: "raw" }, "image", "wrong_type"],
  ] as const)("rejects %j", async (o, kind, reason) => {
    server.use(resource(o));
    expect(await c.verifyAsset(ID, kind)).toEqual({ ok: false, reason });
  });

  it("refuses public_ids outside our folder without calling Cloudinary", async () => {
    expect(await c.verifyAsset("someone-else/asset", "image")).toEqual({ ok: false, reason: "foreign_asset" });
    expect(await c.verifyAsset("p2a/reports/2026-12/../../x", "image")).toEqual({ ok: false, reason: "foreign_asset" });
  });

  it("handles missing assets", async () => {
    server.use(http.get(ADMIN, () => new HttpResponse(null, { status: 404 })));
    expect(await c.verifyAsset(ID, "image")).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("destroy", () => {
  it("sends a signed destroy request", async () => {
    let form: URLSearchParams | undefined;
    server.use(
      http.post("https://api.cloudinary.com/v1_1/demo/image/destroy", async ({ request }) => {
        form = new URLSearchParams(await request.text());
        return HttpResponse.json({ result: "ok" });
      }),
    );
    expect(await c.destroy(ID, "image")).toBe(true);
    const params = { public_id: ID, timestamp: form!.get("timestamp")!, invalidate: "true" };
    expect(form!.get("signature")).toBe(signParams(params, "secret"));
  });
});
