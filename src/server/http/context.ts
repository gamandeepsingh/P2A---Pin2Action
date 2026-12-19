import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { getDb } from "@/server/db/client";
import { rateLimit, rateLimitHeaders, type RateLimitRule } from "@/server/services/ratelimit";
import { clientIp, DEVICE_COOKIE, fingerprint, ipHash, newDeviceId, normaliseDeviceId } from "./fingerprint";

export interface RequestContext {
  ip: string;
  deviceId: string;
  /** true when we minted the device id on this request — caller must set the cookie. */
  newDevice: boolean;
  fingerprint: string;
  ipKey: string;
}

export function requestContext(req: NextRequest): RequestContext {
  const ip = clientIp(req.headers);
  const existing = normaliseDeviceId(req.cookies.get(DEVICE_COOKIE)?.value);
  const deviceId = existing ?? newDeviceId();
  const salt = env().fingerprintSalt;
  return {
    ip,
    deviceId,
    newDevice: !existing,
    fingerprint: fingerprint({ ip, deviceId }, salt),
    ipKey: ipHash(ip, salt),
  };
}

export function withDeviceCookie<T extends NextResponse>(res: T, ctx: RequestContext): T {
  if (ctx.newDevice) {
    res.cookies.set(DEVICE_COOKIE, ctx.deviceId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return res;
}

export function jsonError(status: number, code: string, message: string, headers?: Record<string, string>) {
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

/** Rate-limit by IP hash (cookie rotation doesn't help an attacker). Returns a 429 response or null. */
export async function enforceRateLimit(ctx: RequestContext, rule: RateLimitRule) {
  try {
    const r = await rateLimit(await getDb(), rule, ctx.ipKey);
    if (!r.allowed) {
      return jsonError(
        429,
        "rate_limited",
        "Too many requests — please try again a little later.",
        rateLimitHeaders(r),
      );
    }
  } catch (err) {
    console.error("[ratelimit] failing open:", err instanceof Error ? err.message : err);
  }
  return null;
}
