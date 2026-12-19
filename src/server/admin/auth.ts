import "server-only";
import { currentUser } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import { env } from "@/lib/env";

interface ClerkEmail {
  emailAddress: string;
  verification: { status: string } | null;
}

/** Only verified addresses count, compared case-insensitively against the allowlist. */
export function adminEmailFrom(emails: ClerkEmail[], allowlist: string[]): string | null {
  const allowed = new Set(allowlist.map((e) => e.trim().toLowerCase()));
  const match = emails.find((e) => e.verification?.status === "verified" && allowed.has(e.emailAddress.toLowerCase()));
  return match ? match.emailAddress.toLowerCase() : null;
}

/** The signed-in admin's email, or null for anyone else (including Clerk errors). */
export async function adminEmail(): Promise<string | null> {
  try {
    const user = await currentUser();
    return user ? adminEmailFrom(user.emailAddresses, env().ADMIN_ALLOWED_EMAILS) : null;
  } catch {
    return null;
  }
}

/**
 * Gate for every admin page and action. Wrong slug, signed out, or not allowlisted all look
 * exactly like a missing page — the console's existence is never revealed.
 */
export async function requireAdmin(slug?: string): Promise<string> {
  if (slug !== undefined && slug !== env().ADMIN_ROUTE_SLUG) notFound();
  const email = await adminEmail();
  if (!email) notFound();
  return email;
}
