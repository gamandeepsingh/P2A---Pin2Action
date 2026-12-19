// Deterministic, fake configuration for every non-live test.
// Real keys from .env are never loaded by the test runner.
const testEnv: Record<string, string> = {
  NODE_ENV: "test",
  ANTHROPIC_API_KEY: "sk-ant-test",
  CLAUDE_MODEL: "claude-haiku-5-5",
  CLAUDE_WRITER_MODEL: "claude-sonnet-5-5",
  MONGODB_URI: "mongodb://127.0.0.1:27017",
  MONGODB_DB: "pin2action_test",
  CLOUDINARY_CLOUD_NAME: "test-cloud",
  CLOUDINARY_API_KEY: "123456789012345",
  CLOUDINARY_API_SECRET: "test-cloudinary-secret",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x",
  CLERK_SECRET_KEY: "sk_test_x",
  ADMIN_ROUTE_SLUG: "ops-console",
  ADMIN_ALLOWED_EMAILS: "admin@example.com",
  GOOGLE_MAPS_API_KEY: "test-google-key",
  CRON_SECRET: "test-cron-secret",
  FINGERPRINT_SALT: "test-salt",
  X_API_KEY: "",
  X_API_SECRET: "",
  X_ACCESS_TOKEN: "",
  X_ACCESS_TOKEN_SECRET: "",
};

for (const [k, v] of Object.entries(testEnv)) process.env[k] = v;
