/** The admin console's real route. Never reachable directly — only via the secret slug. */
export const ADMIN_INTERNAL_PATH = "/x-admin";

export type AdminRouting = { kind: "block" } | { kind: "rewrite"; pathname: string } | null;

/** Decide what the proxy does with a path (pure, so it can be tested without Next). */
export function adminRouting(pathname: string, slug: string | undefined): AdminRouting {
  const internal = ADMIN_INTERNAL_PATH;
  if (pathname === internal || pathname.startsWith(`${internal}/`)) return { kind: "block" };
  if (!slug) return null;
  const pub = `/${slug}`;
  if (pathname === pub || pathname.startsWith(`${pub}/`))
    return { kind: "rewrite", pathname: internal + pathname.slice(pub.length) };
  return null;
}
