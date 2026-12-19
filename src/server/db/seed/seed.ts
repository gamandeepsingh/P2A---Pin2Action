import { readFile } from "node:fs/promises";
import path from "node:path";
import { MongoBulkWriteError, type Db } from "mongodb";
import { collections } from "../collections";
import { ensureIndexes } from "../indexes";
import type { AuthorityDoc, Corporation, CorporationDoc, PolygonGeometry, SettingsDoc, WardDoc } from "../types";
import { CORPORATIONS } from "../types";
import authoritiesSeed from "./authorities.json";

const GEO_DIR = path.join(process.cwd(), "data", "geo");

interface Feature<P> {
  type: "Feature";
  properties: P;
  geometry: PolygonGeometry;
}

interface WardProps {
  ward_uid: string;
  ward_no: number;
  ward_name: string;
  ward_name_kn?: string;
  corporation: string;
  osm_id?: number;
}

interface CorpProps {
  corporation: string;
  name: string;
  name_kn?: string;
}

function asCorporation(v: string): Corporation {
  if (!(CORPORATIONS as readonly string[]).includes(v)) throw new Error(`Unknown corporation: ${v}`);
  return v as Corporation;
}

async function readFeatures<P>(file: string): Promise<Feature<P>[]> {
  const json = JSON.parse(await readFile(path.join(GEO_DIR, file), "utf8"));
  return json.features as Feature<P>[];
}

export function wardDocsFromFeatures(features: Feature<WardProps>[]): WardDoc[] {
  return features.map((f) => ({
    _id: f.properties.ward_uid,
    ward_no: f.properties.ward_no,
    ward_name: f.properties.ward_name,
    ward_name_kn: f.properties.ward_name_kn,
    corporation: asCorporation(f.properties.corporation),
    osm_id: f.properties.osm_id,
    geometry: f.geometry,
  }));
}

export async function seedWards(db: Db, features?: Feature<WardProps>[]) {
  const docs = wardDocsFromFeatures(features ?? (await readFeatures<WardProps>("gba_wards.geojson")));
  const { wards } = collections(db);
  try {
    const res = await wards.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
      { ordered: false },
    );
    return { upserted: res.upsertedCount, modified: res.modifiedCount, total: docs.length };
  } catch (err) {
    throw compactGeoError(
      err,
      docs.map((d) => d._id),
    );
  }
}

/** Geo index errors echo the full polygon; report only which features failed. */
function compactGeoError(err: unknown, ids: string[]): Error {
  if (err instanceof MongoBulkWriteError) {
    const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors];
    const failed = errors.map((e) => ids[e.index] ?? `#${e.index}`);
    return new Error(
      `Failed to index ${failed.length} geometries: ${failed.join(", ")}. Run scripts/geo/repair_geojson.py.`,
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

export async function seedCorporations(db: Db, features?: Feature<CorpProps>[]) {
  const fs = features ?? (await readFeatures<CorpProps>("gba_corporations.geojson"));
  const docs: CorporationDoc[] = fs.map((f) => ({
    _id: asCorporation(f.properties.corporation),
    name: f.properties.name,
    name_kn: f.properties.name_kn,
    geometry: f.geometry,
  }));
  const { corporations } = collections(db);
  await corporations.bulkWrite(
    docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
  );
  return { total: docs.length };
}

type AuthoritySeed = Omit<AuthorityDoc, "_id" | "updated_at">;

/**
 * Inserts new handles only. Existing handles are left untouched so that edits made
 * in the admin console (activation, verification, tier changes) survive re-seeding.
 */
export async function seedAuthorities(db: Db, seed: AuthoritySeed[] = authoritiesSeed as AuthoritySeed[]) {
  const { authorities } = collections(db);
  const now = new Date();
  const res = await authorities.bulkWrite(
    seed.map((a) => ({
      updateOne: {
        filter: { handle: a.handle },
        update: { $setOnInsert: { ...a, updated_at: now } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  return { inserted: res.upsertedCount, total: seed.length };
}

export const DEFAULT_SETTINGS: Omit<SettingsDoc, "updated_at"> = {
  _id: "global",
  daily_post_cap: 5,
  min_confidence: 0.7,
  quiet_hours_ist: { start: 23, end: 7 },
  jitter_minutes: { min: 3, max: 25 },
  escalation_thresholds: [5, 10],
  fixed_votes_to_resolve: 3,
};

export async function seedSettings(db: Db) {
  const { settings } = collections(db);
  await settings.updateOne(
    { _id: "global" },
    { $setOnInsert: { ...DEFAULT_SETTINGS, updated_at: new Date() } },
    { upsert: true },
  );
}

export async function seedAll(db: Db) {
  await ensureIndexes(db);
  const wards = await seedWards(db);
  const corporations = await seedCorporations(db);
  const authorities = await seedAuthorities(db);
  await seedSettings(db);
  return { wards, corporations, authorities };
}
