import { NextResponse, type NextRequest } from "next/server";
import { MapQuerySchema } from "@/lib/map-api";
import { getDb } from "@/server/db/client";
import { enforceRateLimit, jsonError, requestContext } from "@/server/http/context";
import { queryMapPins } from "@/server/reports/map";
import { RATE_LIMITS } from "@/server/services/ratelimit";

/** GET /api/map/reports?bbox=w,s,e,n&type=pothole,…&status=open,…&corp=Central&cursor=… */
export async function GET(req: NextRequest) {
  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.mapRead);
  if (limited) return limited;

  const q = MapQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return jsonError(400, "bad_request", q.error.issues[0]?.message ?? "Invalid map query");

  const pins = await queryMapPins(await getDb(), q.data);
  // Public data; a short shared cache absorbs bursts of panning.
  return NextResponse.json(pins, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=60" } });
}
