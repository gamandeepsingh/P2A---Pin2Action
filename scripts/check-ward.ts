/* Usage: pnpm geo:check <lng> <lat> — prints the GBA ward + corporation for a point (uses .env DB). */
import { closeMongo, getDb } from "../src/server/db/client";
import { findWardForPoint } from "../src/server/geo/ward-lookup";

async function main() {
  const [lng, lat] = process.argv.slice(2).map(Number);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw new Error("usage: pnpm geo:check <lng> <lat>");
  console.log(JSON.stringify(await findWardForPoint(await getDb(), [lng, lat])));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
