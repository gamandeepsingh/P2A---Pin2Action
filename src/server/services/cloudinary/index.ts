import "server-only";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { MEDIA_RULES, type MediaKind } from "@/lib/media";
import { signParams } from "./sign";
import { cloudinaryUrls } from "./urls";

export const UPLOAD_FOLDER_ROOT = "p2a/reports";
const API = "https://api.cloudinary.com/v1_1";

export interface UploadTicket {
  cloud_name: string;
  api_key: string;
  resource_type: MediaKind;
  upload_url: string;
  params: Record<string, string>;
  signature: string;
}

export interface VerifiedAsset {
  public_id: string;
  kind: MediaKind;
  bytes: number;
  format: string;
  width?: number;
  height?: number;
  duration?: number;
}

export type VerifyResult = { ok: true; asset: VerifiedAsset } | { ok: false; reason: string };

interface Config {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function createCloudinary(cfg: Config) {
  const f = (...args: Parameters<typeof fetch>) => (cfg.fetchImpl ?? globalThis.fetch)(...args);
  const now = cfg.now ?? (() => Date.now());
  const auth = "Basic " + Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString("base64");
  const urls = cloudinaryUrls(cfg.cloudName);

  return {
    urls,

    /**
     * Signed upload ticket. The server chooses folder + public_id (clients can't overwrite
     * other assets) and locks allowed formats. Size/duration are re-verified after upload.
     */
    createUploadTicket(kind: MediaKind): UploadTicket {
      const month = new Date(now()).toISOString().slice(0, 7);
      const params: Record<string, string> = {
        timestamp: String(Math.floor(now() / 1000)),
        folder: `${UPLOAD_FOLDER_ROOT}/${month}`,
        public_id: randomUUID(),
        allowed_formats: MEDIA_RULES[kind].formats.join(","),
        overwrite: "false",
        tags: "p2a,pending",
      };
      return {
        cloud_name: cfg.cloudName,
        api_key: cfg.apiKey,
        resource_type: kind,
        upload_url: `${API}/${cfg.cloudName}/${kind}/upload`,
        params,
        signature: signParams(params, cfg.apiSecret),
      };
    },

    /** Authoritative check of an uploaded asset via the Admin API — never trust client metadata. */
    async verifyAsset(publicId: string, kind: MediaKind): Promise<VerifyResult> {
      if (!/^p2a\/reports\/\d{4}-\d{2}\/[0-9a-f-]{36}$/.test(publicId)) return { ok: false, reason: "foreign_asset" };
      let res: Response;
      try {
        res = await f(`${API}/${cfg.cloudName}/resources/${kind}/upload/${publicId}`, {
          headers: { authorization: auth },
          signal: AbortSignal.timeout(8_000),
        });
      } catch {
        return { ok: false, reason: "unreachable" };
      }
      if (res.status === 404) return { ok: false, reason: "not_found" };
      if (!res.ok) return { ok: false, reason: `http_${res.status}` };
      const r = (await res.json()) as {
        public_id: string;
        resource_type: string;
        format: string;
        bytes: number;
        width?: number;
        height?: number;
        duration?: number;
      };
      if (r.resource_type !== kind) return { ok: false, reason: "wrong_type" };
      if (!(MEDIA_RULES[kind].formats as readonly string[]).includes(r.format))
        return { ok: false, reason: "bad_format" };
      if (!(r.bytes > 0) || r.bytes > MEDIA_RULES[kind].maxBytes) return { ok: false, reason: "too_large" };
      if (
        kind === "video" &&
        !(typeof r.duration === "number" && r.duration <= MEDIA_RULES.video.maxDurationSec + 0.5)
      ) {
        return { ok: false, reason: "too_long" };
      }
      return {
        ok: true,
        asset: {
          public_id: r.public_id,
          kind,
          bytes: r.bytes,
          format: r.format,
          width: r.width,
          height: r.height,
          duration: r.duration,
        },
      };
    },

    /** Delete an asset (used by the 7-day purge of rejected media and for oversized uploads). */
    async destroy(publicId: string, kind: MediaKind): Promise<boolean> {
      const params = { public_id: publicId, timestamp: String(Math.floor(now() / 1000)), invalidate: "true" };
      const body = new URLSearchParams({
        ...params,
        api_key: cfg.apiKey,
        signature: signParams(params, cfg.apiSecret),
      });
      try {
        const res = await f(`${API}/${cfg.cloudName}/${kind}/destroy`, { method: "POST", body });
        const json = (await res.json()) as { result?: string };
        return json.result === "ok" || json.result === "not found";
      } catch {
        return false;
      }
    },
  };
}

export type CloudinaryService = ReturnType<typeof createCloudinary>;

let instance: CloudinaryService | null = null;
export function cloudinary(): CloudinaryService {
  const e = env();
  instance ??= createCloudinary({
    cloudName: e.CLOUDINARY_CLOUD_NAME,
    apiKey: e.CLOUDINARY_API_KEY,
    apiSecret: e.CLOUDINARY_API_SECRET,
  });
  return instance;
}
export function setCloudinary(c: CloudinaryService | null) {
  instance = c;
}
