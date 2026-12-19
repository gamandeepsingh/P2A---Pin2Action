import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { locate } from "@/server/location/locate";
import { geocoder } from "@/server/services/geocoder";
import { RATE_LIMITS } from "@/server/services/ratelimit";

const Query = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{10,300}$/),
  session: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
});

/** GET /api/location/place?id=&session= → coordinates for a picked suggestion, located in GBA. */
export async function GET(req: NextRequest) {
  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.locationSearch);
  if (limited) return limited;

  const q = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return jsonError(400, "bad_request", "Invalid place");

  try {
    const place = await geocoder().placeDetails(q.data.id, q.data.session);
    if (!place) return jsonError(404, "not_found", "Couldn't find that place — try another search or drop a pin.");
    const result = await locate(await getDb(), geocoder(), place.lng, place.lat, place.formatted_address);
    return withDeviceCookie(NextResponse.json(result), ctx);
  } catch {
    return jsonError(502, "search_unavailable", "Search is unavailable right now — try dropping a pin instead.");
  }
}
