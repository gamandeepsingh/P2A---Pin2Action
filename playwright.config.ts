import { defineConfig, devices } from "@playwright/test";
import { E2E_DB } from "./tests/e2e/constants";

const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `pnpm next dev --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    // Never reuse a normal dev server: e2e needs the fake AI and its own database.
    reuseExistingServer: false,
    timeout: 180_000,
    env: { E2E: "1", P2A_FAKE_AI: "1", MONGODB_DB: E2E_DB },
  },
});
