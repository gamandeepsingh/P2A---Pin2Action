import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { getSettings } from "@/server/db/settings";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { currentUserId } from "@/server/http/user";
import { voteFixed } from "@/server/reports/fixed";
import { parseId } from "@/server/reports/public";
import { RATE_LIMITS } from "@/server/services/ratelimit";

/** POST /api/reports/:id/fixed — a citizen says the problem has been fixed. */
export async function POST(req: NextRequest, { params }: RouteContext<"/api/reports/[id]/fixed">) {
  const { id } = await params;
  const _id = parseId(id);
  if (!_id) return jsonError(404, "not_found", "Report not found");

  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.confirm);
  if (limited) return limited;

  const db = await getDb();
  const settings = await getSettings(db);
  const result = await voteFixed(
    db,
    _id,
    { fingerprint: ctx.fingerprint, user_id: await currentUserId() },
    settings.fixed_votes_to_resolve,
  );
  if (result.outcome === "not_open") return jsonError(404, "not_found", "Report not found");
  return withDeviceCookie(NextResponse.json(result, { headers: { "cache-control": "no-store" } }), ctx);
}
