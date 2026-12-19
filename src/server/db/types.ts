import type { ObjectId } from "mongodb";
import type { GeoPoint } from "@/lib/geo/bengaluru";
import type { DedupRule, IssueType } from "@/lib/issue-types";

export const CORPORATIONS = ["Central", "East", "West", "North", "South"] as const;
export type Corporation = (typeof CORPORATIONS)[number];

export type PolygonGeometry =
  { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] };

export interface WardDoc {
  _id: string; // ward_uid, e.g. "CENTRAL-022"
  ward_no: number; // 1..N within its corporation (not globally unique)
  ward_name: string;
  ward_name_kn?: string;
  corporation: Corporation;
  osm_id?: number;
  geometry: PolygonGeometry;
}

export interface CorporationDoc {
  _id: Corporation;
  name: string;
  name_kn?: string;
  geometry: PolygonGeometry;
}

export type AuthorityScope = "ward" | "corporation" | "city" | "state";
export type AuthorityTier = 1 | 2 | 3;

export interface AuthorityDoc {
  _id?: ObjectId;
  handle: string; // "@NammaBESCOM" — unique
  name: string;
  scope_type: AuthorityScope;
  /** ward_uid | corporation (lowercase) | "bengaluru" | "karnataka" */
  scope_id: string;
  department: string;
  tier: AuthorityTier;
  issue_types: IssueType[];
  /** Lower number = preferred when the 2–4 handle cap forces a choice. */
  priority: number;
  is_active: boolean;
  /** false = flagged for manual review in the admin console. */
  verified: boolean;
  evidence?: string;
  notes?: string;
  updated_at: Date;
}

export type ReportStatus = "queued" | "published" | "escalated" | "resolved" | "rejected";

export interface MediaItem {
  url: string;
  public_id: string;
  type: "image" | "video";
  keyframe_url?: string | null;
  width?: number;
  height?: number;
  bytes?: number;
  duration?: number;
}

export interface ReportDoc {
  _id?: ObjectId;
  status: ReportStatus;
  reject_reason: string | null;
  reject_code?: string | null;
  issue_type: IssueType | null;
  severity_score: number | null;
  confidence: number | null;
  location: GeoPoint;
  formatted_address: string | null;
  ward_id: string | null;
  ward_name: string | null;
  corporation: Corporation | null;
  raw_description: string;
  summary_en: string | null;
  detected_language: string | null;
  privacy_warning?: boolean;
  media: MediaItem[];
  confirmation_count: number;
  fixed_count: number;
  x_tweet_id: string | null;
  x_post_text: string | null;
  x_dry_run?: boolean;
  tagged_handles: string[];
  escalation_levels_sent: number[];
  escalation_replies?: { level: number; text: string; x_tweet_id: string; dry_run: boolean; at: Date }[];
  merged_into?: ObjectId | null;
  user_id: string | null; // Clerk user id when signed in
  reporter_fingerprint: string;
  idempotency_key?: string;
  created_at: Date;
  updated_at: Date;
  published_at?: Date | null;
  resolved_at?: Date | null;
  /** Set when rejected media was deleted from Cloudinary by the 7-day purge. */
  media_purged_at?: Date;
}

export type ConfirmationKind = "duplicate" | "fixed";

export interface ConfirmationDoc {
  _id?: ObjectId;
  report_id: ObjectId;
  kind: ConfirmationKind;
  reporter_fingerprint: string;
  user_id: string | null;
  note: string | null;
  media_url: string | null;
  /** Set when the confirmation came from a report submission (replay-safe). */
  idempotency_key?: string;
  created_at: Date;
}

export type JobType = "publish_report" | "escalation_reply" | "purge_rejected_media";
export type JobStatus = "pending" | "running" | "done" | "failed" | "dead" | "cancelled";

export interface JobDoc {
  _id?: ObjectId;
  type: JobType;
  status: JobStatus;
  payload: Record<string, unknown>;
  /** Unique key so the same logical job can never be enqueued twice. */
  dedupe_key: string;
  run_after: Date;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  locked_until: Date | null;
  locked_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface RateLimitDoc {
  _id: string; // `${bucket}:${key}:${windowStart}`
  count: number;
  expires_at: Date;
}

export interface SettingsDoc {
  _id: "global";
  daily_post_cap: number;
  min_confidence: number;
  quiet_hours_ist: { start: number; end: number };
  jitter_minutes: { min: number; max: number };
  escalation_thresholds: number[];
  fixed_votes_to_resolve: number;
  /** Admin overrides of the per-category dedup radius/window (FR-4 "configurable"). */
  dedup_rules?: Partial<Record<IssueType, DedupRule>>;
  updated_at: Date;
}

export interface AuditLogDoc {
  _id?: ObjectId;
  actor: string; // admin email
  action: string;
  target: string;
  details?: Record<string, unknown>;
  created_at: Date;
}
