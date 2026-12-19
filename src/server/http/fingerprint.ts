import { createHash, randomUUID } from "node:crypto";

export const DEVICE_COOKIE = "p2a_did";
const DEVICE_ID_RE = /^[a-f0-9-]{36}$/;

/** First hop of x-forwarded-for (set by Vercel / proxies), else x-real-ip. */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "0.0.0.0";
}

export function normaliseDeviceId(raw: string | undefined | null): string | null {
  return raw && DEVICE_ID_RE.test(raw) ? raw : null;
}

export function newDeviceId(): string {
  return randomUUID();
}

/**
 * Privacy-preserving reporter fingerprint (PRD §6 "hashed IP/session").
 * Raw IPs are never stored. Different salts → unlinkable fingerprints.
 */
export function fingerprint(parts: { ip: string; deviceId: string | null }, salt: string): string {
  return createHash("sha256")
    .update(`${salt}|${parts.ip}|${parts.deviceId ?? "-"}`)
    .digest("hex")
    .slice(0, 32);
}

/** IP-only hash — rate limits must hold even when the attacker rotates cookies. */
export function ipHash(ip: string, salt: string): string {
  return createHash("sha256").update(`${salt}|ip|${ip}`).digest("hex").slice(0, 32);
}
