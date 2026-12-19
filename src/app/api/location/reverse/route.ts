import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { locate } from "@/server/location/locate";
import { geocoder } from "@/server/services/geocoder";
import { RATE_LIMITS } from "@/server/services/ratelimit";

const Query = z.object({ lng: z.coerce.number().min(-180).max(180), lat: z.coerce.number().min(-90).max(90) });

/** GET /api/location/reverse?lng=&lat= → ward, corporation, address, or out-of-bounds message. */
export async function GET(req: NextRequest) {
  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.locationReverse);
  if (limited) return limited;

  const q = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return jsonError(400, "bad_request", "lng and lat are required numbers");

  const result = await locate(await getDb(), geocoder(), q.data.lng, q.data.lat);
  return withDeviceCookie(NextResponse.json(result), ctx);
}
