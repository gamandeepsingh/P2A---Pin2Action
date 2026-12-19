import type { ReportStatus } from "@/server/db/types";

export const STATUS_LABELS: Record<ReportStatus, string> = {
  queued: "Queued for posting",
  published: "Posted on X",
  escalated: "Escalated",
  resolved: "Resolved",
  rejected: "Not accepted",
};

export const STATUS_VARIANT: Record<ReportStatus, "default" | "secondary" | "outline" | "destructive"> = {
  queued: "secondary",
  published: "default",
  escalated: "destructive",
  resolved: "outline",
  rejected: "outline",
};
