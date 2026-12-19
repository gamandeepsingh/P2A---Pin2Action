import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { enforceRateLimit, jsonError, requestContext } from "@/server/http/context";
import { getPublicReport } from "@/server/reports/public";
import { RATE_LIMITS } from "@/server/services/ratelimit";

/** GET /api/reports/:id — public view (map popups). */
export async function GET(req: NextRequest, { params }: RouteContext<"/api/reports/[id]">) {
  const limited = await enforceRateLimit(requestContext(req), RATE_LIMITS.mapRead);
  if (limited) return limited;
  const report = await getPublicReport(await getDb(), (await params).id);
  if (!report) return jsonError(404, "not_found", "Report not found");
  return NextResponse.json(report, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=60" } });
}
