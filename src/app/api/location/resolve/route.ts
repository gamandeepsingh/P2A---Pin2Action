import { NextResponse, type NextRequest } from "next/server";
import { readJson } from "@/server/http/body";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { locate } from "@/server/location/locate";
import { resolveMapLink } from "@/server/location/resolve-link";
import { geocoder } from "@/server/services/geocoder";
import { RATE_LIMITS } from "@/server/services/ratelimit";

const Body = z.object({ url: z.string().trim().min(1).max(4096) });

const MESSAGES: Record<string, string> = {
  not_a_url: "That doesn't look like a link. Paste a Google Maps link like maps.app.goo.gl/…",
  not_google_maps: "Only Google Maps links are supported right now.",
  unsafe_redirect: "That link redirects somewhere unexpected, so we didn't follow it.",
  too_many_redirects: "That link redirects too many times.",
  unreachable: "Couldn't open that link. Try sharing it again from Google Maps, or drop a pin instead.",
  no_location: "Couldn't find a location in that link. Try dropping a pin instead.",
};

/** POST /api/location/resolve {url} → Google Maps link → GBA-validated point. */
export async function POST(req: NextRequest) {
  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.locationResolve);
  if (limited) return limited;

  const body = Body.safeParse(await readJson(req));
  if (!body.success) return jsonError(400, "bad_request", MESSAGES.not_a_url);

  const resolved = await resolveMapLink(body.data.url);
  if (!resolved.ok) return jsonError(422, resolved.error, MESSAGES[resolved.error]);

  let lng: number;
  let lat: number;
  let address: string | null = null;
  if (resolved.result.kind === "coords") {
    ({ lng, lat } = resolved.result);
  } else {
    const hit = await geocoder()
      .geocode(resolved.result.query)
      .catch(() => null);
    if (!hit) return jsonError(422, "no_location", MESSAGES.no_location);
    ({ lng, lat } = hit);
    address = hit.formatted_address;
  }

  const result = await locate(await getDb(), geocoder(), lng, lat, address);
  return withDeviceCookie(NextResponse.json(result), ctx);
}
