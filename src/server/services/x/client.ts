import { oauthHeader, type OAuthKeys } from "./oauth1";

const API = "https://api.x.com/2";
/** X accepts up to 8 MB per APPEND segment; 4 MB keeps memory and retries small. */
export const CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_STATUS_POLLS = 30;

export class XApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** 429 / 5xx / network: worth retrying later. 4xx (auth, duplicate content, policy): not. */
    readonly retryable: boolean,
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

export type MediaCategory = "tweet_image" | "tweet_video" | "tweet_gif";

interface ClientOpts {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export function createXClient(keys: OAuthKeys, opts: ClientOpts = {}) {
  const f = (...a: Parameters<typeof fetch>) => (opts.fetchImpl ?? globalThis.fetch)(...a);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function call<T>(method: "GET" | "POST", url: string, body?: { json?: unknown; form?: FormData }): Promise<T> {
    const headers: Record<string, string> = { authorization: oauthHeader(keys, method, url) };
    let payload: BodyInit | undefined;
    if (body?.json !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body.json);
    } else if (body?.form) {
      payload = body.form; // fetch sets the multipart boundary
    }
    let res: Response;
    try {
      res = await f(url, { method, headers, body: payload, signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      throw new XApiError(`X request failed: ${err instanceof Error ? err.message : err}`, 0, true);
    }
    const text = await res.text();
    if (!res.ok) {
      const reset = Number(res.headers.get("x-rate-limit-reset"));
      const retryAfterSec =
        res.status === 429 && reset ? Math.max(60, reset - Math.floor(Date.now() / 1000)) : undefined;
      // Error bodies never contain our secrets, but keep them short in logs.
      throw new XApiError(
        `X ${method} ${new URL(url).pathname} → ${res.status}: ${text.slice(0, 300)}`,
        res.status,
        res.status === 429 || res.status >= 500,
        retryAfterSec,
      );
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  return {
    /** Chunked v2 upload: initialize → append × n → finalize → poll status while processing. */
    async uploadMedia(bytes: Uint8Array, mediaType: string, category: MediaCategory): Promise<string> {
      const init = await call<{ data: { id: string } }>("POST", `${API}/media/upload/initialize`, {
        json: { media_type: mediaType, total_bytes: bytes.byteLength, media_category: category },
      });
      const id = init.data.id;

      for (let i = 0, seg = 0; i < bytes.byteLength; i += CHUNK_BYTES, seg++) {
        const form = new FormData();
        form.append("segment_index", String(seg));
        form.append("media", new Blob([bytes.slice(i, i + CHUNK_BYTES)], { type: "application/octet-stream" }));
        await call("POST", `${API}/media/upload/${id}/append`, { form });
      }

      type Processing = { state: "pending" | "in_progress" | "succeeded" | "failed"; check_after_secs?: number };
      const fin = await call<{ data: { processing_info?: Processing } }>("POST", `${API}/media/upload/${id}/finalize`);
      let info = fin.data.processing_info;
      for (let polls = 0; info && info.state !== "succeeded"; polls++) {
        if (info.state === "failed") throw new XApiError(`X media processing failed for ${id}`, 400, false);
        if (polls >= MAX_STATUS_POLLS) throw new XApiError(`X media processing timed out for ${id}`, 504, true);
        await sleep(Math.min(10, info.check_after_secs ?? 2) * 1000);
        const st = await call<{ data: { processing_info?: Processing } }>(
          "GET",
          `${API}/media/upload?command=STATUS&media_id=${encodeURIComponent(id)}`,
        );
        info = st.data.processing_info;
      }
      return id;
    },

    async postTweet(p: { text: string; mediaIds?: string[]; replyTo?: string }): Promise<{ id: string }> {
      const json: Record<string, unknown> = { text: p.text };
      if (p.mediaIds?.length) json.media = { media_ids: p.mediaIds };
      if (p.replyTo) json.reply = { in_reply_to_tweet_id: p.replyTo };
      const res = await call<{ data: { id: string } }>("POST", `${API}/tweets`, { json });
      return { id: res.data.id };
    },
  };
}

export type XClient = ReturnType<typeof createXClient>;
