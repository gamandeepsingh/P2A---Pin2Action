import { ObjectId } from "mongodb";
import type { GeoPoint } from "@/lib/geo/bengaluru";
import type { ReportDoc } from "@/server/db/types";

/** A point `metres` due north of [lng, lat]. */
export function northOf([lng, lat]: [number, number], metres: number): [number, number] {
  return [lng, lat + metres / 111_195];
}

export const MG_ROAD: [number, number] = [77.6065, 12.9755];

export function reportDoc(over: Partial<ReportDoc> & { at?: [number, number] } = {}): ReportDoc {
  const { at = MG_ROAD, ...rest } = over;
  const now = new Date();
  return {
    _id: new ObjectId(),
    status: "published",
    reject_reason: null,
    issue_type: "pothole",
    severity_score: 3,
    confidence: 0.9,
    location: { type: "Point", coordinates: at } as GeoPoint,
    formatted_address: "MG Road",
    ward_id: "CENTRAL-025",
    ward_name: "Test ward",
    corporation: "Central",
    raw_description: "Pothole near the metro pillar",
    summary_en: "Pothole near the metro pillar",
    detected_language: "en",
    media: [],
    confirmation_count: 1,
    fixed_count: 0,
    x_tweet_id: null,
    x_post_text: null,
    tagged_handles: [],
    escalation_levels_sent: [],
    user_id: null,
    reporter_fingerprint: `fp-${new ObjectId().toHexString()}`,
    created_at: now,
    updated_at: now,
    ...rest,
  };
}
