import Anthropic from "@anthropic-ai/sdk";
import { http, HttpResponse } from "msw";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

export interface CapturedRequest {
  body: Record<string, unknown> & { model: string; messages: { content: unknown }[]; system?: string };
  headers: Headers;
  url: string;
}

export function claudeMessage(text: string, stop_reason = "end_turn") {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "test-model",
    content: [{ type: "text", text }],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

/** MSW handler that answers each Messages call with the next reply in `replies`. */
export function messagesHandler(replies: (object | string | { refusal: true })[], captured: CapturedRequest[] = []) {
  let i = 0;
  return http.post(`${ANTHROPIC_URL}*`, async ({ request }) => {
    captured.push({
      body: (await request.json()) as CapturedRequest["body"],
      headers: request.headers,
      url: request.url,
    });
    const r = replies[Math.min(i++, replies.length - 1)];
    if (typeof r === "object" && "refusal" in r) {
      return HttpResponse.json({ ...claudeMessage(""), content: [], stop_reason: "refusal" });
    }
    return HttpResponse.json(claudeMessage(typeof r === "string" ? r : JSON.stringify(r)));
  });
}

export const testClient = () => new Anthropic({ apiKey: "sk-ant-test", maxRetries: 0 });
