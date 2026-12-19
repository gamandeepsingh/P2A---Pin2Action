import "server-only";
import { auth } from "@clerk/nextjs/server";

/** Clerk user id for the current request, or null (signed out, or Clerk unavailable). */
export async function currentUserId(): Promise<string | null> {
  try {
    return (await auth()).userId ?? null;
  } catch (err) {
    console.warn("[auth] treating request as signed out:", err instanceof Error ? err.message : err);
    return null;
  }
}
