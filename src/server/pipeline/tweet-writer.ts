import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { anthropic, ClaudeUnavailableError, logUsage, models } from "@/server/services/claude/client";
import { scrubPii } from "./pii";
import { WRITER_PROMPT_VERSION, WRITER_SYSTEM, writerUserText, type WriterInput } from "./prompts/tweet-writer";
import { composeTweet, enforceTweetRules, similarity, SIMILARITY_LIMIT, tweetLength } from "./tweet-guards";

const DraftSchema = z.object({ post: z.string() });

export interface WrittenTweet {
  body: string;
  text: string; // body + handles, final
  attempts: number;
  violations: string[];
  promptVersion: string;
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

async function draft(client: Anthropic, input: WriterInput, retryNote?: string) {
  const model = models().writer;
  // Server-side refusal fallback ("default" routes by refusal category) — Sonnet 5.5 recommendation.
  const res = await client.beta.messages.parse({
    model,
    max_tokens: 2000,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    system: WRITER_SYSTEM,
    output_config: { effort: "medium", format: zodOutputFormat(DraftSchema) },
    messages: [{ role: "user", content: writerUserText(input, retryNote) }],
  });
  logUsage("writer", model, res.usage);
  if (res.stop_reason === "refusal" || !res.parsed_output) return null;
  return res.parsed_output.post;
}

/**
 * Step 3 — natural tweet. Up to 3 drafts: regenerate when the guards had to change
 * something structural (banned prefix) or the draft is too similar to a recent post.
 */
export async function writeTweet(
  input: WriterInput,
  handles: string[],
  client: Anthropic = anthropic(),
): Promise<WrittenTweet> {
  const safeInput = { ...input, description: scrubPii(input.description) };
  let note: string | undefined;
  let last: { text: string; violations: string[] } | null = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    let raw: string | null;
    try {
      raw = await draft(client, safeInput, note);
    } catch (err) {
      throw new ClaudeUnavailableError("Tweet writer call failed", err);
    }
    if (!raw) {
      note = "it was empty";
      continue;
    }
    const guarded = enforceTweetRules(raw);
    last = guarded;
    const similar = input.recentPosts.find((p) => similarity(p, guarded.text) >= SIMILARITY_LIMIT);

    if (guarded.violations.includes("banned_prefix")) note = "it started with a label/template prefix";
    else if (similar) note = "it was too similar to a recent post";
    else if (tweetLength(guarded.text) < 40) note = "it was too short to be useful";
    else
      return {
        body: guarded.text,
        text: composeTweet(guarded.text, handles),
        attempts: attempt,
        violations: guarded.violations,
        promptVersion: WRITER_PROMPT_VERSION,
      };
  }

  // Deterministic, still-natural fallback built only from verified facts.
  const body =
    last && !last.violations.includes("banned_prefix") && tweetLength(last.text) >= 40
      ? last.text
      : `${input.summary_en.replace(/\.$/, "")}. Could someone please take a look?`;
  const cleaned = enforceTweetRules(body).text;
  return {
    body: cleaned,
    text: composeTweet(cleaned, handles),
    attempts: 3,
    violations: ["fallback"],
    promptVersion: WRITER_PROMPT_VERSION,
  };
}
