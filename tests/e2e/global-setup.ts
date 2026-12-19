import { MongoClient } from "mongodb";
import { collections } from "../../src/server/db/collections";
import { seedAll } from "../../src/server/db/seed/seed";
import type { ReportDoc } from "../../src/server/db/types";
import { E2E_DB } from "./constants";

/** Published pins far from the submission tests' spots (they pick points near Cubbon Park). */
const MAP_FIXTURES = [
  { at: [77.7499, 12.9698], status: "published", ward: ["EAST-038", "Whitefield", "East"], count: 3 },
  { at: [77.7505, 12.9701], status: "escalated", ward: ["EAST-038", "Whitefield", "East"], count: 6 },
  { at: [77.5838, 12.925], status: "resolved", ward: ["SOUTH-001", "Jayanagar", "South"], count: 1 },
] as const;

function fixture(f: (typeof MAP_FIXTURES)[number]): ReportDoc {
  const now = new Date();
  return {
    status: f.status,
    reject_reason: null,
    issue_type: "pothole",
    severity_score: 3,
    confidence: 0.9,
    location: { type: "Point", coordinates: [...f.at] },
    formatted_address: `${f.ward[1]}, Bengaluru`,
    ward_id: f.ward[0],
    ward_name: f.ward[1],
    corporation: f.ward[2],
    raw_description: "e2e fixture",
    summary_en: `E2E fixture pothole in ${f.ward[1]}`,
    detected_language: "en",
    media: [],
    confirmation_count: f.count,
    fixed_count: 0,
    x_tweet_id: "dryrun-e2e",
    x_post_text: "e2e",
    x_dry_run: true,
    tagged_handles: ["@GBA_office"],
    escalation_levels_sent: [],
    user_id: null,
    reporter_fingerprint: "e2e-fixture",
    created_at: now,
    updated_at: now,
    published_at: now,
  };
}

/** Seed a dedicated e2e database (wards, authorities, settings) and clear reports from earlier runs. */
export default async function globalSetup() {
  process.loadEnvFile(".env");
  const client = await new MongoClient(process.env.MONGODB_URI!).connect();
  try {
    const db = client.db(E2E_DB);
    await seedAll(db);
    const c = collections(db);
    await Promise.all([
      c.reports.deleteMany({}),
      c.confirmations.deleteMany({}),
      c.jobs.deleteMany({}),
      c.rateLimits.deleteMany({}),
    ]);
    await c.reports.insertMany(MAP_FIXTURES.map(fixture));
  } finally {
    await client.close();
  }
}
