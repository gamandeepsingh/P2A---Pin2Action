import type { SubmitReportBody, SubmitResult } from "@/lib/report-api";
import { handle } from "./location-client";

export interface FixedVoteResponse {
  outcome: "counted" | "already_voted";
  fixed_count: number;
  resolved: boolean;
}

export const reportApi = {
  submit: (body: SubmitReportBody) =>
    fetch("/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then(handle<SubmitResult>),

  voteFixed: (id: string) => fetch(`/api/reports/${id}/fixed`, { method: "POST" }).then(handle<FixedVoteResponse>),
};
