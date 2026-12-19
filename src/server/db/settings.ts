import type { Db } from "mongodb";
import { DEDUP_RULES, type DedupRule, type IssueType } from "@/lib/issue-types";
import { collections } from "./collections";
import type { SettingsDoc } from "./types";

export type Settings = Omit<SettingsDoc, "_id" | "updated_at" | "dedup_rules"> & {
  dedup_rules: Record<IssueType, DedupRule>;
};

export const DEFAULT_SETTINGS: Omit<SettingsDoc, "updated_at"> = {
  _id: "global",
  daily_post_cap: 5,
  min_confidence: 0.7,
  quiet_hours_ist: { start: 23, end: 7 },
  jitter_minutes: { min: 3, max: 25 },
  escalation_thresholds: [5, 10],
  fixed_votes_to_resolve: 3,
};

/** Stored admin settings layered over the defaults; a missing doc or field never breaks the pipeline. */
export async function getSettings(db: Db): Promise<Settings> {
  const doc = await collections(db).settings.findOne({ _id: "global" });
  const { _id, updated_at, dedup_rules, ...rest } = { ...DEFAULT_SETTINGS, ...doc };
  void _id;
  void updated_at;
  return { ...rest, dedup_rules: { ...DEDUP_RULES, ...dedup_rules } };
}
