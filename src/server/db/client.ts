import { MongoClient, type Db } from "mongodb";
import { env } from "@/lib/env";

interface MongoCache {
  client: MongoClient | null;
  promise: Promise<MongoClient> | null;
  override: Db | null;
}

// Survive Next.js hot reloads in dev without opening a new pool each time.
const g = globalThis as typeof globalThis & { __p2aMongo?: MongoCache };
const cache: MongoCache = (g.__p2aMongo ??= { client: null, promise: null, override: null });

export async function getMongoClient(): Promise<MongoClient> {
  if (cache.client) return cache.client;
  cache.promise ??= new MongoClient(env().MONGODB_URI, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10_000,
    appName: "pin2action",
  })
    .connect()
    .then((c) => (cache.client = c))
    .catch((err) => {
      cache.promise = null;
      throw err;
    });
  return cache.promise;
}

export async function getDb(): Promise<Db> {
  if (cache.override) return cache.override;
  const client = await getMongoClient();
  return client.db(env().MONGODB_DB);
}

/** Tests: point every getDb() call at an in-memory database. */
export function setDbOverride(db: Db | null) {
  cache.override = db;
}

export async function closeMongo() {
  await cache.client?.close();
  cache.client = null;
  cache.promise = null;
}
