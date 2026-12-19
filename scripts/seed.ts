/* Usage: pnpm db:seed — creates indexes and seeds wards, corporations, authorities, settings. */
import { closeMongo, getDb } from "../src/server/db/client";
import { seedAll } from "../src/server/db/seed/seed";

async function main() {
  const db = await getDb();
  const result = await seedAll(db);
  console.log("Seed complete:", JSON.stringify(result, null, 2));
}

main()
  .catch((err) => {
    console.error("Seed failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
