import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { anthropic, ClaudeUnavailableError, logUsage, models } from "@/server/services/claude/client";
import { DEDUP_SYSTEM, dedupUserText, type DedupCandidate } from "./prompts/dedup";

export const DedupVerdictSchema = z.object({
  is_duplicate: z.boolean(),
  matched_report_id: z.string().nullable(),
  reason: z.string(),
});
export type DedupVerdict = z.infer<typeof DedupVerdictSchema>;

export const MAX_DEDUP_CANDIDATES = 5;

/** Never trust an id that wasn't offered (guards against hallucinated ids). */
export function sanitizeDedup(v: DedupVerdict, candidates: DedupCandidate[]): DedupVerdict {
  const ids = new Set(candidates.map((c) => c.id));
  if (v.is_duplicate && v.matched_report_id && ids.has(v.matched_report_id)) return v;
  return {
    is_duplicate: false,
    matched_report_id: null,
    reason: v.is_duplicate ? `unmatched id ignored: ${v.reason}` : v.reason,
  };
}

/** Step 2 — semantic tie-breaker, only called when MongoDB found nearby candidates. */
export async function judgeDuplicate(
  newSummary: string,
  candidates: DedupCandidate[],
  client: Anthropic = anthropic(),
): Promise<DedupVerdict> {
  const top = candidates.slice(0, MAX_DEDUP_CANDIDATES);
  if (top.length === 0) return { is_duplicate: false, matched_report_id: null, reason: "no candidates" };
  const model = models().fast;
  let res;
  try {
    res = await client.messages.parse({
      model,
      max_tokens: 2000,
      system: DEDUP_SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(DedupVerdictSchema) },
      messages: [{ role: "user", content: dedupUserText(newSummary, top) }],
    });
  } catch (err) {
    throw new ClaudeUnavailableError("Dedup call failed", err);
  }
  logUsage("dedup", model, res.usage);
  if (!res.parsed_output)
    return { is_duplicate: false, matched_report_id: null, reason: `no verdict (${res.stop_reason})` };
  return sanitizeDedup(res.parsed_output, top);
}
