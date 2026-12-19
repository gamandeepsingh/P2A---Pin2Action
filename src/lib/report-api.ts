import { z } from "zod";
import { MEDIA_RULES } from "./media";
import { DESCRIPTION_LIMITS } from "./report-input";

/** POST /api/reports body — shared by the stepper and the route handler. */
export const SubmitReportSchema = z.object({
  /** One per submission attempt; replays (double-tap, retry after 503) return the first result. */
  idempotency_key: z.uuid(),
  lng: z.number().finite(),
  lat: z.number().finite(),
  media: z
    .array(z.object({ public_id: z.string().min(1).max(200), kind: z.enum(["image", "video"]) }))
    .min(1)
    .max(MEDIA_RULES.maxFiles),
  description: z.string().trim().min(DESCRIPTION_LIMITS.min).max(DESCRIPTION_LIMITS.max),
});
export type SubmitReportBody = z.infer<typeof SubmitReportSchema>;

export type SubmitResult =
  | { outcome: "queued"; report_id: string; handles: string[] }
  | { outcome: "duplicate"; report_id: string; confirmation_count: number }
  | { outcome: "rejected"; code: string; message: string };
