import "server-only";
import type { Db } from "mongodb";
import { geocoder } from "@/server/services/geocoder";
import { cloudinary } from "@/server/services/cloudinary";
import { decide } from "./gatekeeper";
import type { SubmitDeps } from "./submit";

/**
 * Deterministic stand-ins for Claude and the Cloudinary Admin API, used only by the Playwright
 * suite (P2A_FAKE_AI=1, never in production). Geocoding and the ward lookup stay real.
 */
export const fakesEnabled = () => process.env.P2A_FAKE_AI === "1" && process.env.NODE_ENV !== "production";

export function e2eDeps(db: Db): SubmitDeps {
  return {
    db,
    geocoder: geocoder(),
    cloudinary: {
      urls: cloudinary().urls,
      verifyAsset: async (public_id, kind) =>
        /^p2a\/reports\/\d{4}-\d{2}\/[0-9a-f-]{36}$/.test(public_id)
          ? { ok: true, asset: { public_id, kind, bytes: 1000, format: kind === "image" ? "png" : "mp4" } }
          : { ok: false, reason: "foreign_asset" },
    },
    gate: async ({ description }, min) => {
      const notCivic = /selfie/i.test(description);
      return decide(
        {
          is_valid_civic_issue: !notCivic,
          is_spam_or_nsfw: false,
          is_defamatory_or_personal_attack: false,
          reject_code: notCivic ? "not_civic" : null,
          reject_reason: null,
          detected_language: "en",
          issue_type: "pothole",
          severity_score: 3,
          summary_en: `Pothole reported: ${description.slice(0, 120)}`,
          privacy_warning: false,
          confidence: 0.9,
        },
        min,
      );
    },
    judge: async (_summary, candidates) => ({
      is_duplicate: true,
      matched_report_id: candidates[0].id,
      reason: "e2e: nearest candidate",
    }),
  };
}
