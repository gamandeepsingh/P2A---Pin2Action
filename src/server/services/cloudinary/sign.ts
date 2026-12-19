import { createHash } from "node:crypto";

/**
 * Cloudinary request signature: sort params, join `k=v` with `&`, append the API
 * secret, SHA-1 hex. Empty values and file/cloud_name/resource_type/api_key are excluded.
 * https://cloudinary.com/documentation/authentication_signatures
 */
export function signParams(params: Record<string, string | number | boolean | undefined | null>, apiSecret: string) {
  const EXCLUDED = new Set(["file", "cloud_name", "resource_type", "api_key", "signature"]);
  const toSign = Object.entries(params)
    .filter(([k, v]) => !EXCLUDED.has(k) && v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return createHash("sha1")
    .update(toSign + apiSecret)
    .digest("hex");
}
