import "server-only";
import { CONSENT_HOST, MAPS_HOSTS, parseMapLink, SHORT_LINK_HOSTS, type ParsedMapLink } from "@/lib/geo/map-links";

export const MAX_REDIRECTS = 5;
export const HOP_TIMEOUT_MS = 5_000;

export type ResolveError = "not_a_url" | "not_google_maps" | "unsafe_redirect" | "too_many_redirects" | "unreachable";

export type ResolvedLink = Exclude<ParsedMapLink, { kind: "short" } | { kind: "invalid" }>;

/** Only these hosts are ever contacted. Everything else is refused before any request is made. */
export function isAllowedHop(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === "https:" &&
    (url.port === "" || url.port === "443") &&
    url.username === "" &&
    url.password === "" &&
    (SHORT_LINK_HOSTS.has(host) || MAPS_HOSTS.has(host) || host === CONSENT_HOST)
  );
}

/**
 * Expand a Google Maps link to coordinates (or a text query to geocode).
 * SSRF-safe: manual redirects, strict hostname allowlist on every hop, https only,
 * per-hop timeout, bounded hop count, response bodies never read.
 */
export async function resolveMapLink(
  input: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; result: ResolvedLink } | { ok: false; error: ResolveError }> {
  let parsed = parseMapLink(input);
  if (parsed.kind === "invalid") return { ok: false, error: parsed.reason };
  if (parsed.kind !== "short") return { ok: true, result: parsed };

  let current = new URL(parsed.url);
  for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
    if (!isAllowedHop(current)) return { ok: false, error: "unsafe_redirect" };

    let res: Response;
    try {
      res = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(HOP_TIMEOUT_MS),
        headers: { "user-agent": "Mozilla/5.0 (compatible; Pin2ActionLinkResolver/1.0)", accept: "text/html" },
      });
    } catch {
      return { ok: false, error: "unreachable" };
    }
    // We never need the body; release the socket (fire-and-forget).
    void res.body?.cancel().catch(() => {});

    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) return { ok: false, error: "unreachable" };

    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return { ok: false, error: "unsafe_redirect" };
    }
    if (!isAllowedHop(next)) return { ok: false, error: "unsafe_redirect" };

    parsed = parseMapLink(next.toString());
    if (parsed.kind === "invalid") return { ok: false, error: parsed.reason };
    if (parsed.kind !== "short") return { ok: true, result: parsed };
    current = next;
  }
  return { ok: false, error: "too_many_redirects" };
}
