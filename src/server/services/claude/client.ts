import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";

let instance: Anthropic | null = null;

/** Shared Anthropic client. SDK retries 429/5xx twice with backoff; we cap each call at 60 s. */
export function anthropic(): Anthropic {
  instance ??= new Anthropic({ apiKey: env().ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 });
  return instance;
}

/** Tests: inject a client (e.g. pointed at MSW). */
export function setAnthropic(client: Anthropic | null) {
  instance = client;
}

export const models = () => ({
  /** Fast + cheap: spam/validity gate, dedup tie-breaker. */
  fast: env().CLAUDE_MODEL,
  /** Natural tweet writing. */
  writer: env().CLAUDE_WRITER_MODEL,
});

export class ClaudeUnavailableError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "ClaudeUnavailableError";
  }
}

/** Log token usage without content (no PII in logs). */
export function logUsage(step: string, model: string, usage: { input_tokens: number; output_tokens: number }) {
  if (process.env.NODE_ENV === "test") return;
  console.info(`[claude] ${step} model=${model} in=${usage.input_tokens} out=${usage.output_tokens}`);
}
