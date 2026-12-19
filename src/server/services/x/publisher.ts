import { randomUUID } from "node:crypto";
import type { MediaKind } from "@/lib/media";
import type { MediaCategory, XClient } from "./client";

export interface PublishMedia {
  url: string; // X-friendly Cloudinary delivery URL
  kind: MediaKind;
}

export interface Publisher {
  readonly dryRun: boolean;
  post(p: { text: string; media?: PublishMedia[]; replyTo?: string }): Promise<{ id: string }>;
}

/** URLs are banned from posts (PRD FR-5); this is the last line of defence before X. */
export const URL_PATTERN = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|in|org|net|ly|co|io|me|gov)\b/i;

export class UnsafePostError extends Error {}

function assertSafe(text: string) {
  if (URL_PATTERN.test(text)) throw new UnsafePostError("Refusing to post text containing a URL");
}

/** Never touches X: the would-be post is stored and shown in the admin console. */
export function dryRunPublisher(): Publisher {
  return {
    dryRun: true,
    async post({ text }) {
      assertSafe(text);
      return { id: `dryrun-${randomUUID()}` };
    },
  };
}

const MAX_MEDIA = 4; // X allows 4 images or 1 video per post

export function livePublisher(x: XClient, fetchImpl: typeof fetch = globalThis.fetch): Publisher {
  return {
    dryRun: false,
    async post({ text, media = [], replyTo }) {
      assertSafe(text);
      // X can't mix a video with images: prefer the first video alone, else up to 4 images.
      const video = media.find((m) => m.kind === "video");
      const chosen = video ? [video] : media.slice(0, MAX_MEDIA);
      const mediaIds: string[] = [];
      for (const m of chosen) {
        const res = await fetchImpl(m.url, { signal: AbortSignal.timeout(60_000) });
        if (!res.ok) throw new Error(`Couldn't fetch media for X (${res.status})`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        const type = m.kind === "video" ? "video/mp4" : "image/jpeg";
        const category: MediaCategory = m.kind === "video" ? "tweet_video" : "tweet_image";
        mediaIds.push(await x.uploadMedia(bytes, type, category));
      }
      return x.postTweet({ text, mediaIds, replyTo });
    },
  };
}
