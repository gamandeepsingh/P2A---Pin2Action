import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { geocoder } from "@/server/services/geocoder";
import { RATE_LIMITS } from "@/server/services/ratelimit";

const Query = z.object({
  q: z.string().trim().min(2).max(120),
  session: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
});

/** GET /api/location/search?q=&session= → Bengaluru-restricted place suggestions. */
export async function GET(req: NextRequest) {
  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.locationSearch);
  if (limited) return limited;

  const q = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return NextResponse.json({ suggestions: [] });

  try {
    const suggestions = await geocoder().autocomplete(q.data.q, q.data.session);
    return withDeviceCookie(NextResponse.json({ suggestions }), ctx);
  } catch {
    return jsonError(502, "search_unavailable", "Search is unavailable right now — try dropping a pin instead.");
  }
}
