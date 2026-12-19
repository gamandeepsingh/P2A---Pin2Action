import { MongoClient } from "mongodb";
import { collections } from "../../src/server/db/collections";
import { seedAll } from "../../src/server/db/seed/seed";
import { E2E_DB } from "./constants";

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
  } finally {
    await client.close();
  }
}
