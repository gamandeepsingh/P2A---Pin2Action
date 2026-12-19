/**
 * Deterministic enforcement of the PRD tweet rules — the prompt asks nicely, this guarantees it.
 */
import { scrubPii } from "./pii";

export const MAX_TWEET = 280;

const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|in|org|net|ly|gl|co|io|me|gov\.in)(?:\/\S*)?/gi;
const MENTION_RE = /(^|[^\w])@(\w{1,15})/g;
const HASHTAG_RE = /#([\p{L}\p{N}_]+)/gu;
const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
const BANNED_PREFIX_RE =
  /^\s*(?:[^\p{L}\p{N}]*\s*)?(?:alert|urgent|attention|complaint\s*#?|report\s*(?:id|#)|ticket\s*#?|issue\s*#|\w+\s+alert)\b\s*[:!#-]?/iu;

export interface GuardResult {
  text: string;
  violations: string[];
}

/** Clean model output; return what had to be fixed so callers can regenerate if needed. */
export function enforceTweetRules(raw: string): GuardResult {
  const violations: string[] = [];
  let t = raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“]|["”]$/g, "");

  if (URL_RE.test(t)) violations.push("url");
  t = t.replace(URL_RE, "").trim();

  if (MENTION_RE.test(t)) violations.push("mention");
  t = t.replace(MENTION_RE, "$1$2");

  let tags = 0;
  t = t.replace(HASHTAG_RE, (_m, word: string) => (++tags <= 1 ? `#${word}` : word));
  if (tags > 1) violations.push("hashtags");

  let emojis = 0;
  t = t.replace(EMOJI_RE, (m) => (++emojis <= 1 ? m : ""));
  if (emojis > 1) violations.push("emojis");

  const scrubbed = scrubPii(t);
  if (scrubbed !== t) violations.push("pii");
  t = scrubbed
    .replace(/\[(?:phone|email|number) removed\]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (BANNED_PREFIX_RE.test(t)) violations.push("banned_prefix");

  return { text: t.replace(/\s+([,.!?])/g, "$1").trim(), violations };
}

/** X weighted length (twitter-text v3): most Latin/punctuation = 1, CJK/Indic etc = 2, emoji = 2. */
export function tweetLength(text: string): number {
  const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
  let len = 0;
  for (const { segment } of seg.segment(text)) {
    if (/\p{Extended_Pictographic}/u.test(segment)) {
      len += 2;
      continue;
    }
    for (const ch of segment) {
      const cp = ch.codePointAt(0)!;
      const light =
        (cp >= 0 && cp <= 4351) ||
        (cp >= 8192 && cp <= 8205) ||
        (cp >= 8208 && cp <= 8223) ||
        (cp >= 8242 && cp <= 8247);
      len += light ? 1 : 2;
    }
  }
  return len;
}

/** Append backend-chosen handles; trim the body (at a word boundary) so the whole post fits. */
export function composeTweet(body: string, handles: string[]): string {
  const tail = handles.length ? `\n\n${handles.join(" ")}` : "";
  const budget = MAX_TWEET - tweetLength(tail);
  let b = body.trim();
  if (tweetLength(b) > budget) {
    while (tweetLength(b + "…") > budget && b.includes(" ")) b = b.slice(0, b.lastIndexOf(" "));
    b = b.replace(/[,;:\s]+$/, "") + "…";
  }
  return b + tail;
}

/** Word-trigram Jaccard similarity — catches near-duplicate posts X would throttle. */
export function similarity(a: string, b: string): number {
  const grams = (s: string) => {
    const w = s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter(Boolean);
    const g = new Set<string>();
    for (let i = 0; i + 2 < w.length; i++) g.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
    return g;
  };
  const A = grams(a);
  const B = grams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export const SIMILARITY_LIMIT = 0.45;
