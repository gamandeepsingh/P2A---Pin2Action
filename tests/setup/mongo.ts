import { randomUUID } from "node:crypto";
import { MongoClient, type Db } from "mongodb";
import { afterAll, beforeAll, inject } from "vitest";
import { setDbOverride } from "@/server/db/client";

let client: MongoClient;
let db: Db;

beforeAll(async () => {
  client = await new MongoClient(inject("mongoUri")).connect();
  db = client.db(`t_${randomUUID().slice(0, 8)}`);
  setDbOverride(db);
});

afterAll(async () => {
  setDbOverride(null);
  await db?.dropDatabase();
  await client?.close();
});

/** The isolated database for the current test file. */
export function testDb(): Db {
  return db;
}
