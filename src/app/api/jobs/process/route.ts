import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { purgeRejectedMedia } from "@/server/admin/purge";
import { getDb } from "@/server/db/client";
import { jsonError } from "@/server/http/context";
import { processJobs } from "@/server/jobs/runner";
import { jobHandlers } from "@/server/jobs/wiring";
import { cloudinary } from "@/server/services/cloudinary";

function authorized(req: NextRequest): boolean {
  const secret = env().CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** Cron entry point (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). */
async function run(req: NextRequest) {
  if (!authorized(req)) return jsonError(401, "unauthorized", "Unauthorized");
  const db = await getDb();
  const summary = await processJobs(db, jobHandlers(db), { workerId: `cron-${randomUUID().slice(0, 8)}` });
  // Housekeeping never blocks publishing.
  const purge = await purgeRejectedMedia(db, cloudinary()).catch((err) => ({
    error: err instanceof Error ? err.message : String(err),
  }));
  return NextResponse.json({ ...summary, purge }, { headers: { "cache-control": "no-store" } });
}

export const GET = run;
export const POST = run;
