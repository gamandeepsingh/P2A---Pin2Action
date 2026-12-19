import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { adminRouting } from "@/lib/admin-route";

/**
 * Clerk session handling for every route, plus the hidden admin console: `/${ADMIN_ROUTE_SLUG}`
 * is rewritten to the internal route, and the internal route itself is a plain 404.
 * The console page and its actions still check the admin allowlist themselves.
 */
/** Our origins on top of Clerk's defaults (Clerk adds its own Frontend API, Turnstile, etc.). */
const CSP_DIRECTIVES = {
  "connect-src": ["https://api.cloudinary.com", "https://res.cloudinary.com", "https://tiles.openfreemap.org"],
  "img-src": ["data:", "blob:", "https://res.cloudinary.com", "https://tiles.openfreemap.org"],
  "media-src": ["self", "blob:", "https://res.cloudinary.com"],
  "worker-src": ["self", "blob:"],
  "font-src": ["self"],
  "frame-ancestors": ["none"],
  "object-src": ["none"],
  "base-uri": ["self"],
};

export default clerkMiddleware(
  (_auth, req) => {
    const route = adminRouting(req.nextUrl.pathname, process.env.ADMIN_ROUTE_SLUG);
    if (!route) return;
    if (route.kind === "block") return new NextResponse("Not Found", { status: 404 });
    const url = req.nextUrl.clone();
    url.pathname = route.pathname;
    const res = NextResponse.rewrite(url);
    res.headers.set("x-robots-tag", "noindex, nofollow");
    return res;
  },
  // Non-strict mode: a nonce-based policy would force every page to render dynamically
  // and lose the prerendered (PPR) shells.
  { contentSecurityPolicy: { directives: CSP_DIRECTIVES } },
);

export const config = {
  matcher: [
    // Skip Next internals and static files unless they appear in search params.
    "/((?!_next|vendor/|[^?]*\\.(?:html?|css|js(?!on)|mjs|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
