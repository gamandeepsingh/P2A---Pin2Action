import type { Db } from "mongodb";
import { collections } from "@/server/db/collections";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
}

export interface RateLimitRule {
  bucket: string;
  limit: number;
  windowSec: number;
}

export const RATE_LIMITS = {
  reportSubmit: { bucket: "report", limit: 5, windowSec: 3600 }, // PRD §7: 5 submissions / hour
  uploadSign: { bucket: "upload", limit: 20, windowSec: 3600 },
  locationSearch: { bucket: "loc-search", limit: 60, windowSec: 60 },
  locationResolve: { bucket: "loc-resolve", limit: 20, windowSec: 60 },
  locationReverse: { bucket: "loc-reverse", limit: 60, windowSec: 60 },
  confirm: { bucket: "confirm", limit: 30, windowSec: 3600 },
  mapRead: { bucket: "map", limit: 120, windowSec: 60 },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Fixed-window counter in MongoDB (atomic $inc + upsert). Expired windows are
 * removed by the TTL index on `expires_at`. Fails open on DB errors so an
 * outage in the limiter never blocks citizens — the caller logs it.
 */
export async function rateLimit(
  db: Db,
  rule: RateLimitRule,
  key: string,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const windowMs = rule.windowSec * 1000;
  const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
  const resetAt = new Date(windowStart + windowMs);
  const id = `${rule.bucket}:${key}:${windowStart}`;

  const bump = () =>
    collections(db).rateLimits.findOneAndUpdate(
      { _id: id },
      { $inc: { count: 1 }, $setOnInsert: { expires_at: resetAt } },
      { upsert: true, returnDocument: "after" },
    );
  // Two first-hits racing on the same upsert can raise E11000; the retry then hits the existing doc.
  const doc = await bump().catch((err: { code?: number }) => {
    if (err?.code === 11000) return bump();
    throw err;
  });
  const count = doc?.count ?? 1;
  return {
    allowed: count <= rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - count),
    resetAt,
  };
}

export function rateLimitHeaders(r: RateLimitResult): Record<string, string> {
  return {
    "RateLimit-Limit": String(r.limit),
    "RateLimit-Remaining": String(r.remaining),
    "RateLimit-Reset": String(Math.max(0, Math.ceil((r.resetAt.getTime() - Date.now()) / 1000))),
  };
}
