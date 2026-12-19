import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EvidenceUploader } from "@/components/report/evidence-uploader";
import type { UploadedMedia } from "@/lib/upload/cloudinary-upload";

const UPLOAD_URL = "https://api.cloudinary.com/v1_1/test-cloud/image/upload";
let signCalls = 0;
type Fields = Map<string, { value: string; filename?: string }>;
let uploadForms: Fields[] = [];

/** jsdom's multipart bodies don't round-trip through undici's formData(); parse the text instead. */
async function parseMultipart(request: Request): Promise<Fields> {
  const boundary = /boundary=(.+)$/.exec(request.headers.get("content-type") ?? "")?.[1];
  const text = await request.text();
  const fields: Fields = new Map();
  for (const part of text.split(`--${boundary}`)) {
    const m = /name="([^"]+)"(?:; filename="([^"]*)")?[\s\S]*?\r\n\r\n([\s\S]*)\r\n$/.exec(part);
    if (m) fields.set(m[1], { value: m[3], filename: m[2] });
  }
  return fields;
}

// Cloudinary is cross-origin: jsdom's XHR runs a CORS preflight like a real browser.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "*",
};

const server = setupServer(
  http.options(UPLOAD_URL, () => new HttpResponse(null, { status: 204, headers: CORS })),
  http.post("*/api/upload-signature", async ({ request }) => {
    signCalls++;
    const b = (await request.json()) as { mime: string };
    return HttpResponse.json({
      upload_url: UPLOAD_URL,
      api_key: "123",
      signature: "sig",
      params: {
        timestamp: "1",
        folder: "p2a/reports/2026-12",
        public_id: `id-${signCalls}`,
        allowed_formats: "jpg",
        mime: b.mime,
      },
    });
  }),
  http.post(UPLOAD_URL, async ({ request }) => {
    const form = await parseMultipart(request);
    uploadForms.push(form);
    return HttpResponse.json(
      {
        public_id: `p2a/reports/2026-12/${form.get("public_id")?.value}`,
        secure_url: "https://res.cloudinary.com/x.jpg",
        bytes: 1234,
        width: 10,
        height: 10,
      },
      { headers: CORS },
    );
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
});
afterEach(() => {
  server.resetHandlers();
  signCalls = 0;
  uploadForms = [];
});
afterAll(() => server.close());

const jpeg = (name = "pothole.jpg", size = 2048) => new File([new Uint8Array(size)], name, { type: "image/jpeg" });

let onChange: ReturnType<typeof vi.fn<(m: UploadedMedia[], busy: boolean) => void>>;
beforeEach(() => {
  onChange = vi.fn<(m: UploadedMedia[], busy: boolean) => void>();
});

describe("EvidenceUploader", () => {
  it("signs then uploads directly to Cloudinary with the signed params", async () => {
    render(<EvidenceUploader onChange={onChange} />);
    await userEvent.upload(screen.getByTestId("gallery-input"), jpeg());

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        [expect.objectContaining({ public_id: "p2a/reports/2026-12/id-1", kind: "image" })],
        false,
      ),
    );
    expect(signCalls).toBe(1);
    const form = uploadForms[0];
    expect(form.get("signature")?.value).toBe("sig");
    expect(form.get("api_key")?.value).toBe("123");
    expect(form.get("folder")?.value).toBe("p2a/reports/2026-12");
    expect(form.get("file")?.filename).toBe("pothole.jpg");
  });

  it("rejects unsupported files client-side without requesting a signature", async () => {
    render(<EvidenceUploader onChange={onChange} />);
    const gif = new File([new Uint8Array(10)], "funny.gif", { type: "image/gif" });
    await userEvent.upload(screen.getByTestId("gallery-input"), gif, { applyAccept: false });
    expect(await screen.findByRole("alert")).toHaveTextContent(/only jpeg, png or webp/i);
    expect(signCalls).toBe(0);
  });

  it("rejects oversized photos before signing", async () => {
    render(<EvidenceUploader onChange={onChange} />);
    await userEvent.upload(screen.getByTestId("gallery-input"), jpeg("huge.jpg", 11 * 1024 * 1024));
    expect(await screen.findByRole("alert")).toHaveTextContent(/under 10 MB/);
    expect(signCalls).toBe(0);
  });

  it("shows server-side refusal and allows retry", async () => {
    server.use(
      http.post(
        "*/api/upload-signature",
        () =>
          HttpResponse.json(
            { error: { message: "Too many requests — please try again a little later." } },
            { status: 429 },
          ),
        { once: true },
      ),
    );
    render(<EvidenceUploader onChange={onChange} />);
    await userEvent.upload(screen.getByTestId("gallery-input"), jpeg());
    expect(await screen.findByRole("alert")).toHaveTextContent(/too many requests/i);
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ kind: "image" })], false));
  });

  it("caps at 3 files and lets you remove one", async () => {
    render(<EvidenceUploader onChange={onChange} />);
    await userEvent.upload(screen.getByTestId("gallery-input"), [
      jpeg("a.jpg"),
      jpeg("b.jpg"),
      jpeg("c.jpg"),
      jpeg("d.jpg"),
    ]);
    const list = await screen.findByRole("list", { name: /selected evidence/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("button", { name: /gallery/i })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: /remove b.jpg/i }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    await waitFor(() => expect(onChange.mock.lastCall?.[0]).toHaveLength(2));
  });
});
