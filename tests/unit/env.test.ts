import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/env";

const base = {
  NODE_ENV: "development",
  ANTHROPIC_API_KEY: "sk-ant-x",
  MONGODB_URI: "mongodb+srv://u:p@cluster0.example.mongodb.net/?retryWrites=true",
  CLOUDINARY_CLOUD_NAME: "c",
  CLOUDINARY_API_KEY: "k",
  CLOUDINARY_API_SECRET: "s",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk",
  CLERK_SECRET_KEY: "sk",
  ADMIN_ROUTE_SLUG: "ops-console",
  ADMIN_ALLOWED_EMAILS: " Me@Example.com ,  other@x.in ",
  GOOGLE_MAPS_API_KEY: "g",
};

describe("parseServerEnv", () => {
  it("parses a valid config and applies defaults", () => {
    const env = parseServerEnv(base);
    expect(env.CLAUDE_MODEL).toBe("claude-haiku-5-5");
    expect(env.CLAUDE_WRITER_MODEL).toBe("claude-sonnet-5-5");
    expect(env.MONGODB_DB).toBe("pin2action");
  });

  it("normalises the admin email allowlist (trim + lowercase)", () => {
    expect(parseServerEnv(base).ADMIN_ALLOWED_EMAILS).toEqual(["me@example.com", "other@x.in"]);
  });

  it("runs X publishing in dry-run mode unless all four X keys are present", () => {
    expect(parseServerEnv(base).xEnabled).toBe(false);
    expect(parseServerEnv({ ...base, X_API_KEY: "a", X_API_SECRET: "b", X_ACCESS_TOKEN: "c" }).xEnabled).toBe(false);
    expect(
      parseServerEnv({ ...base, X_API_KEY: "a", X_API_SECRET: "b", X_ACCESS_TOKEN: "c", X_ACCESS_TOKEN_SECRET: "d" })
        .xEnabled,
    ).toBe(true);
  });

  it("treats blank X keys as missing", () => {
    expect(parseServerEnv({ ...base, X_API_KEY: "  " }).X_API_KEY).toBeUndefined();
  });

  it.each([
    ["ANTHROPIC_API_KEY", undefined],
    ["MONGODB_URI", "postgres://nope"],
    ["ADMIN_ROUTE_SLUG", "Ops Console!"],
    ["ADMIN_ALLOWED_EMAILS", " , "],
    ["GOOGLE_MAPS_API_KEY", undefined],
  ])("rejects bad %s", (key, value) => {
    expect(() => parseServerEnv({ ...base, [key]: value })).toThrow(new RegExp(key));
  });

  it("does not leak secret values in the error message", () => {
    try {
      parseServerEnv({ ...base, MONGODB_URI: "postgres://user:supersecret@host" });
      expect.unreachable();
    } catch (e) {
      expect(String(e)).not.toContain("supersecret");
    }
  });

  it("requires CRON_SECRET and FINGERPRINT_SALT in production", () => {
    expect(() => parseServerEnv({ ...base, NODE_ENV: "production" })).toThrow(/CRON_SECRET/);
    expect(() => parseServerEnv({ ...base, NODE_ENV: "production", CRON_SECRET: "c" })).toThrow(/FINGERPRINT_SALT/);
    expect(
      parseServerEnv({ ...base, NODE_ENV: "production", CRON_SECRET: "c", FINGERPRINT_SALT: "s" }).fingerprintSalt,
    ).toBe("s");
  });
});
