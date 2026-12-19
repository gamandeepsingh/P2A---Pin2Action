import { NextResponse, type NextRequest } from "next/server";
import { readJson } from "@/server/http/body";
import { z } from "zod";
import { checkMedia } from "@/lib/media";
import { enforceRateLimit, jsonError, requestContext, withDeviceCookie } from "@/server/http/context";
import { cloudinary } from "@/server/services/cloudinary";
import { RATE_LIMITS } from "@/server/services/ratelimit";

const Body = z.object({
  mime: z.string().max(100),
  bytes: z.number().int().positive(),
  duration: z.number().nonnegative().nullable().optional(),
});

/**
 * POST /api/upload-signature — validates declared type/size/duration BEFORE signing
 * (PRD §7 cost control), then returns a signed direct-to-Cloudinary upload ticket.
 */
export async function POST(req: NextRequest) {
  const ctx = requestContext(req);
  const limited = await enforceRateLimit(ctx, RATE_LIMITS.uploadSign);
  if (limited) return limited;

  const body = Body.safeParse(await readJson(req));
  if (!body.success) return jsonError(400, "bad_request", "Invalid upload request");

  const check = checkMedia({ mime: body.data.mime, bytes: body.data.bytes, durationSec: body.data.duration });
  if (!check.ok) return jsonError(422, "invalid_media", check.message);

  const ticket = cloudinary().createUploadTicket(check.kind);
  return withDeviceCookie(NextResponse.json(ticket, { headers: { "cache-control": "no-store" } }), ctx);
}
