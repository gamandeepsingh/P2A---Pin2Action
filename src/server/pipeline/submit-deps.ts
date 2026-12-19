import "server-only";
import type { Db } from "mongodb";
import { cloudinary } from "@/server/services/cloudinary";
import { geocoder } from "@/server/services/geocoder";
import { judgeDuplicate } from "./dedup-judge";
import { e2eDeps, fakesEnabled } from "./e2e-fakes";
import { runGatekeeper } from "./gatekeeper";
import type { SubmitDeps } from "./submit";

let override: ((db: Db) => SubmitDeps) | null = null;

/** Production wiring for submitReport. */
export function submitDeps(db: Db): SubmitDeps {
  if (override) return override(db);
  if (fakesEnabled()) return e2eDeps(db);
  return {
    db,
    geocoder: geocoder(),
    cloudinary: cloudinary(),
    gate: (input, minConfidence) => runGatekeeper(input, minConfidence),
    judge: (summary, candidates) => judgeDuplicate(summary, candidates),
  };
}

/** Tests only. */
export function setSubmitDeps(factory: ((db: Db) => SubmitDeps) | null) {
  override = factory;
}
