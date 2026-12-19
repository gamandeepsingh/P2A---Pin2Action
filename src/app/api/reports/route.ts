import { NextResponse, type NextRequest } from "next/server";
import { readJson } from "@/server/http/body";
import { SubmitReportSchema } from "@/lib/report-api";
import { getDb } from "@/server/db/client";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { currentUserId } from "@/server/http/user";
import { submitDeps } from "@/server/pipeline/submit-deps";
import { SubmitError, submitReport } from "@/server/pipeline/submit";
import { ClaudeUnavailableError } from "@/server/services/claude/client";
import { RATE_LIMITS } from "@/server/services/ratelimit";

/** POST /api/reports — the whole citizen submission (PRD §4). */
export async function POST(req: NextRequest) {
  const ctx = requestContext(req);
  const body = SubmitReportSchema.safeParse(await readJson(req));
  if (!body.success) return jsonError(400, "bad_request", "Some details are missing — please check the form.");

  const limited = await enforceRateLimit(ctx, RATE_LIMITS.reportSubmit);
  if (limited) return limited;

  try {
    const deps = submitDeps(await getDb());
    const result = await submitReport(deps, body.data, {
      fingerprint: ctx.fingerprint,
      user_id: await currentUserId(),
    });
    return withDeviceCookie(NextResponse.json(result, { headers: { "cache-control": "no-store" } }), ctx);
  } catch (err) {
    if (err instanceof SubmitError) return jsonError(err.status, err.code, err.message);
    if (err instanceof ClaudeUnavailableError) {
      console.error("[reports] AI unavailable:", err.message);
      return jsonError(
        503,
        "ai_unavailable",
        "We couldn't check your report just now. Please try again in a minute — nothing was lost.",
        { "retry-after": "30" },
      );
    }
    throw err;
  }
}
