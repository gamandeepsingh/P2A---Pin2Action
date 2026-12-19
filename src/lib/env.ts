import { z } from "zod";

const csv = z
  .string()
  .default("")
  .transform((v) =>
    v
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // AI
  ANTHROPIC_API_KEY: z.string().min(1, "ANTHROPIC_API_KEY is required"),
  CLAUDE_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  CLAUDE_WRITER_MODEL: z.string().min(1).default("claude-sonnet-5-5"),

  // Database
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, "MONGODB_URI must be a mongodb:// or mongodb+srv:// URI"),
  MONGODB_DB: z.string().min(1).default("pin2action"),

  // Media
  CLOUDINARY_CLOUD_NAME: z.string().min(1),
  CLOUDINARY_API_KEY: z.string().min(1),
  CLOUDINARY_API_SECRET: z.string().min(1),

  // Auth
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().min(1),
  CLERK_SECRET_KEY: z.string().min(1),

  // Hidden admin
  ADMIN_ROUTE_SLUG: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{2,63}$/, "ADMIN_ROUTE_SLUG must be lowercase letters, digits and dashes"),
  ADMIN_ALLOWED_EMAILS: csv.refine((list) => list.length > 0, "ADMIN_ALLOWED_EMAILS needs at least one email"),

  // X API v2 — all optional; publishing runs in dry-run mode until every key is present
  X_API_KEY: optional,
  X_API_SECRET: optional,
  X_ACCESS_TOKEN: optional,
  X_ACCESS_TOKEN_SECRET: optional,

  // Maps
  GOOGLE_MAPS_API_KEY: z.string().min(1),

  // Jobs / security
  CRON_SECRET: optional,
  FINGERPRINT_SALT: optional,
});

export type ServerEnv = z.infer<typeof serverEnvSchema> & {
  xEnabled: boolean;
  fingerprintSalt: string;
};

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = result.data;

  if (env.NODE_ENV === "production") {
    if (!env.CRON_SECRET)
      throw new Error("Invalid environment configuration:\n  - CRON_SECRET: required in production");
    if (!env.FINGERPRINT_SALT)
      throw new Error("Invalid environment configuration:\n  - FINGERPRINT_SALT: required in production");
  }

  const xEnabled = Boolean(env.X_API_KEY && env.X_API_SECRET && env.X_ACCESS_TOKEN && env.X_ACCESS_TOKEN_SECRET);

  return {
    ...env,
    xEnabled,
    fingerprintSalt: env.FINGERPRINT_SALT ?? "dev-only-fingerprint-salt",
  };
}

let cached: ServerEnv | undefined;

/** Server-side env, validated once. Never import this from client components. */
export function env(): ServerEnv {
  if (!cached) cached = parseServerEnv(process.env);
  return cached;
}

/** Test helper: drop the cached env so a test can change process.env. */
export function resetEnvCache() {
  cached = undefined;
}
