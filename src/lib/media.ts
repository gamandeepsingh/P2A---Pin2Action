/** Media rules shared by client (pre-checks) and server (authoritative checks). PRD FR-2. */
export const MEDIA_RULES = {
  image: {
    mimes: ["image/jpeg", "image/png", "image/webp"] as const,
    formats: ["jpg", "jpeg", "png", "webp"] as const,
    maxBytes: 10 * 1024 * 1024,
  },
  video: {
    mimes: ["video/mp4", "video/quicktime"] as const,
    formats: ["mp4", "mov"] as const,
    maxBytes: 50 * 1024 * 1024,
    maxDurationSec: 30,
  },
  maxFiles: 3,
} as const;

export type MediaKind = "image" | "video";

export type MediaCheck = { ok: true; kind: MediaKind } | { ok: false; message: string };

export function kindForMime(mime: string): MediaKind | null {
  if ((MEDIA_RULES.image.mimes as readonly string[]).includes(mime)) return "image";
  if ((MEDIA_RULES.video.mimes as readonly string[]).includes(mime)) return "video";
  return null;
}

const mb = (b: number) => `${Math.round(b / 1024 / 1024)} MB`;

export function checkMedia(input: { mime: string; bytes: number; durationSec?: number | null }): MediaCheck {
  const kind = kindForMime(input.mime);
  if (!kind) return { ok: false, message: "Only JPEG, PNG or WebP photos and MP4 or MOV videos are supported." };
  const rules = MEDIA_RULES[kind];
  if (!Number.isFinite(input.bytes) || input.bytes <= 0) return { ok: false, message: "That file looks empty." };
  if (input.bytes > rules.maxBytes)
    return { ok: false, message: `${kind === "image" ? "Photos" : "Videos"} must be under ${mb(rules.maxBytes)}.` };
  if (kind === "video") {
    const d = input.durationSec;
    if (d == null || !Number.isFinite(d)) return { ok: false, message: "Couldn't read the video length." };
    if (d > MEDIA_RULES.video.maxDurationSec + 0.5)
      return { ok: false, message: `Videos must be ${MEDIA_RULES.video.maxDurationSec} seconds or shorter.` };
  }
  return { ok: true, kind };
}
