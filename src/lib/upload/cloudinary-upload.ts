import { checkMedia, type MediaKind } from "@/lib/media";

export interface UploadedMedia {
  public_id: string;
  kind: MediaKind;
  secure_url: string;
  bytes: number;
  width?: number;
  height?: number;
  duration?: number;
}

interface Ticket {
  upload_url: string;
  api_key: string;
  params: Record<string, string>;
  signature: string;
}

export class UploadError extends Error {}

/** Read a video's duration in the browser before asking for a signature (PRD §7). */
export function probeVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    const done = (d: number | null) => {
      URL.revokeObjectURL(url);
      v.removeAttribute("src");
      resolve(d);
    };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 10_000);
    v.src = url;
  });
}

async function getTicket(file: File, duration: number | null): Promise<Ticket> {
  const res = await fetch("/api/upload-signature", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mime: file.type, bytes: file.size, duration }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new UploadError(body?.error?.message ?? "Couldn't start the upload. Please try again.");
  return body as Ticket;
}

function xhrUpload(ticket: Ticket, file: File, onProgress: (pct: number) => void, signal?: AbortSignal) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    form.append("api_key", ticket.api_key);
    form.append("signature", ticket.signature);
    for (const [k, v] of Object.entries(ticket.params)) form.append(k, v);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", ticket.upload_url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(json);
      else reject(new UploadError((json.error as { message?: string })?.message ?? "Upload failed. Please try again."));
    };
    xhr.onerror = () => reject(new UploadError("Network error during upload. Check your connection and retry."));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

/** Validate → probe → sign → upload direct to Cloudinary. */
export async function uploadMedia(
  file: File,
  onProgress: (pct: number) => void = () => {},
  signal?: AbortSignal,
): Promise<UploadedMedia> {
  const isVideo = file.type.startsWith("video/");
  const duration = isVideo ? await probeVideoDuration(file) : null;
  const pre = checkMedia({ mime: file.type, bytes: file.size, durationSec: isVideo ? duration : undefined });
  if (!pre.ok) throw new UploadError(pre.message);

  const ticket = await getTicket(file, duration);
  const r = await xhrUpload(ticket, file, onProgress, signal);
  return {
    public_id: String(r.public_id),
    kind: pre.kind,
    secure_url: String(r.secure_url),
    bytes: Number(r.bytes),
    width: r.width as number | undefined,
    height: r.height as number | undefined,
    duration: r.duration as number | undefined,
  };
}
