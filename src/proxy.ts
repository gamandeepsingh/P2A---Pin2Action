import { clerkMiddleware } from "@clerk/nextjs/server";

/** Clerk session handling. Every route stays public; pages decide what signed-in users see. */
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next internals and static files unless they appear in search params.
    "/((?!_next|vendor/|[^?]*\\.(?:html?|css|js(?!on)|mjs|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
