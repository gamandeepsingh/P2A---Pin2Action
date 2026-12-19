import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ISSUE_TYPES, type IssueType } from "@/lib/issue-types";
import { anthropic, ClaudeUnavailableError, logUsage, models } from "@/server/services/claude/client";
import { scrubPii } from "./pii";
import { GATEKEEPER_PROMPT_VERSION, GATEKEEPER_SYSTEM, gatekeeperUserText } from "./prompts/gatekeeper";

export const REJECT_CODES = ["not_civic", "spam", "nsfw", "defamatory", "unclear_media", "mismatch", "other"] as const;
export type RejectCode = (typeof REJECT_CODES)[number] | "low_confidence" | "refused";

/** PRD §4 Step 1 strict JSON (plus reject_code for friendly messaging). */
export const GateVerdictSchema = z.object({
  is_valid_civic_issue: z.boolean(),
  is_spam_or_nsfw: z.boolean(),
  is_defamatory_or_personal_attack: z.boolean(),
  reject_code: z.enum(REJECT_CODES).nullable(),
  reject_reason: z.string().nullable(),
  detected_language: z.string(),
  issue_type: z.enum(ISSUE_TYPES),
  severity_score: z.number().int(),
  summary_en: z.string(),
  privacy_warning: z.boolean(),
  confidence: z.number(),
});
export type GateVerdict = z.infer<typeof GateVerdictSchema>;

export const FRIENDLY_REJECT: Record<RejectCode, string> = {
  not_civic:
    "We couldn't spot a civic issue in this report. Pin2Action is for public problems like potholes, garbage, drains and streetlights.",
  spam: "This looks like it isn't a genuine civic report, so we didn't post it.",
  nsfw: "This media can't be posted publicly. Please share a photo that shows only the civic problem.",
  defamatory:
    "Please describe the problem without naming or accusing individuals — we only post about the issue itself.",
  unclear_media:
    "Couldn't clearly identify a civic issue in the photo — try taking a clearer shot showing the problem.",
  mismatch:
    "The photo and description don't seem to match. Please make sure the photo shows the problem you're describing.",
  low_confidence:
    "Couldn't clearly identify a civic issue in the photo — try taking a clearer shot showing the problem.",
  refused: "This media can't be posted publicly. Please share a photo that shows only the civic problem.",
  other: "We couldn't verify this report. Please try again with a clear photo and a short description of the problem.",
};

export interface GateInput {
  imageUrls: string[]; // Cloudinary vision URLs (JPEG, ≤1568 px; video keyframes)
  description: string;
  address: string | null;
  ward: string | null;
}

export type GateDecision =
  | {
      accepted: true;
      verdict: GateVerdict & { severity_score: number; confidence: number };
      issue_type: IssueType;
      promptVersion: string;
    }
  | {
      accepted: false;
      code: RejectCode;
      friendly: string;
      verdict: GateVerdict | null;
      promptVersion: string;
    };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** PRD auto-reject rules — pure so they can be unit-tested exhaustively. */
export function decide(verdict: GateVerdict, minConfidence: number): GateDecision {
  const v = {
    ...verdict,
    severity_score: clamp(Math.round(verdict.severity_score), 1, 5),
    confidence: clamp(verdict.confidence, 0, 1),
  };
  const reject = (code: RejectCode): GateDecision => ({
    accepted: false,
    code,
    friendly: FRIENDLY_REJECT[code],
    verdict: v,
    promptVersion: GATEKEEPER_PROMPT_VERSION,
  });

  if (v.is_spam_or_nsfw) return reject(v.reject_code === "nsfw" ? "nsfw" : "spam");
  if (v.is_defamatory_or_personal_attack) return reject("defamatory");
  if (!v.is_valid_civic_issue)
    return reject(v.reject_code && v.reject_code !== "spam" && v.reject_code !== "nsfw" ? v.reject_code : "not_civic");
  if (v.confidence < minConfidence) return reject("low_confidence");
  return { accepted: true, verdict: v, issue_type: v.issue_type, promptVersion: GATEKEEPER_PROMPT_VERSION };
}

/** Step 1 — multimodal spam / validity / classification gate (fast model). */
export async function runGatekeeper(
  input: GateInput,
  minConfidence: number,
  client: Anthropic = anthropic(),
): Promise<GateDecision> {
  const model = models().fast;
  const content: Anthropic.ContentBlockParam[] = [
    ...input.imageUrls
      .slice(0, 3)
      .map<Anthropic.ImageBlockParam>((url) => ({ type: "image", source: { type: "url", url } })),
    { type: "text", text: gatekeeperUserText({ ...input, description: scrubPii(input.description) }) },
  ];

  let res;
  try {
    res = await client.messages.parse({
      model,
      max_tokens: 4000,
      system: GATEKEEPER_SYSTEM,
      output_config: { effort: "medium", format: zodOutputFormat(GateVerdictSchema) },
      messages: [{ role: "user", content }],
    });
  } catch (err) {
    throw new ClaudeUnavailableError("Gatekeeper call failed", err);
  }
  logUsage("gatekeeper", model, res.usage);

  if (res.stop_reason === "refusal") {
    return {
      accepted: false,
      code: "refused",
      friendly: FRIENDLY_REJECT.refused,
      verdict: null,
      promptVersion: GATEKEEPER_PROMPT_VERSION,
    };
  }
  if (!res.parsed_output)
    throw new ClaudeUnavailableError(`Gatekeeper returned no verdict (stop_reason=${res.stop_reason})`);
  return decide(res.parsed_output, minConfidence);
}
