/**
 * Civic issue taxonomy + per-category dedup rules (PRD FR-4).
 * Shared by client (labels) and server (routing / dedup).
 */
export const ISSUE_TYPES = [
  "pothole",
  "garbage_blackspot",
  "open_drain",
  "manhole",
  "streetlight",
  "waterlogging",
  "fallen_tree",
  "water_leak",
  "sewage",
  "power_outage",
  "traffic_hazard",
  "encroachment",
  "stray_animals",
  "other",
] as const;

export type IssueType = (typeof ISSUE_TYPES)[number];

export const ISSUE_LABELS: Record<IssueType, string> = {
  pothole: "Pothole",
  garbage_blackspot: "Garbage blackspot",
  open_drain: "Open drain",
  manhole: "Open / broken manhole",
  streetlight: "Broken streetlight",
  waterlogging: "Waterlogging",
  fallen_tree: "Fallen tree",
  water_leak: "Water leak / pipeline",
  sewage: "Sewage overflow",
  power_outage: "Power outage",
  traffic_hazard: "Traffic hazard / signal",
  encroachment: "Footpath encroachment",
  stray_animals: "Stray animals",
  other: "Other civic issue",
};

export interface DedupRule {
  /** Search radius for open duplicates, metres. */
  radiusM: number;
  /** Look-back window, days. */
  windowDays: number;
}

/** PRD FR-4 radius bands: 30–50 m point issues, 75–100 m area issues, 300–500 m network issues. */
export const DEDUP_RULES: Record<IssueType, DedupRule> = {
  pothole: { radiusM: 40, windowDays: 30 },
  streetlight: { radiusM: 40, windowDays: 30 },
  open_drain: { radiusM: 50, windowDays: 30 },
  manhole: { radiusM: 40, windowDays: 30 },
  garbage_blackspot: { radiusM: 100, windowDays: 14 },
  waterlogging: { radiusM: 100, windowDays: 14 },
  fallen_tree: { radiusM: 75, windowDays: 14 },
  encroachment: { radiusM: 75, windowDays: 30 },
  stray_animals: { radiusM: 100, windowDays: 14 },
  traffic_hazard: { radiusM: 75, windowDays: 14 },
  sewage: { radiusM: 100, windowDays: 14 },
  water_leak: { radiusM: 300, windowDays: 14 },
  power_outage: { radiusM: 500, windowDays: 14 },
  other: { radiusM: 50, windowDays: 14 },
};

export function isIssueType(v: unknown): v is IssueType {
  return typeof v === "string" && (ISSUE_TYPES as readonly string[]).includes(v);
}
