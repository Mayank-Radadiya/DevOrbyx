import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { ROOT_DIR, getTestEnv } from "./tests/e2e/helpers/env";

const testEnv = getTestEnv();
const PORT = 3000;
const baseURL = `http://localhost:${PORT}`;
const relayURL = "http://localhost:4001";
const sseTokenSecret = testEnv.SSE_TOKEN_SECRET || "e2e-sse-token-secret-0123456789abcdef";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,

  use: {
    baseURL,
    trace: "retain-on-failure",
  },

  projects: [
    { name: "setup", testMatch: /global\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      dependencies: ["setup"],
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      dependencies: ["setup"],
    },
  ],

  webServer: [
    {
      command: "bun run dev",
      cwd: resolve(ROOT_DIR, "apps/web"),
      url: baseURL,
      timeout: 420_000, // cold Turbopack compile of the dashboard tree is slow
      reuseExistingServer: !process.env.CI,
      env: {
        // next dev must serve the development CSP on plain HTTP.
        NODE_ENV: "development",
        DATABASE_URL: testEnv.DATABASE_URL,
        AUTH_SECRET: testEnv.AUTH_SECRET,
        BETTER_AUTH_SECRET: testEnv.BETTER_AUTH_SECRET,
        BETTER_AUTH_URL: baseURL,
        NEXT_PUBLIC_APP_URL: baseURL,
        NEXT_PUBLIC_CURRENT_LEGAL_VERSION: testEnv.NEXT_PUBLIC_CURRENT_LEGAL_VERSION,
        NEXT_PUBLIC_SSE_URL: relayURL,
        DISABLE_REDIS_CACHE: "true",
        JACKSON_DB_ENGINE: "mem",
        SSE_TOKEN_SECRET: sseTokenSecret,
      },
    },
    {
      command: "bun run start",
      cwd: resolve(ROOT_DIR, "services/sse-relay"),
      url: `${relayURL}/health`,
      reuseExistingServer: !process.env.CI,
      env: {
        // The relay starts subscribing to Redis outside unit-test mode.
        NODE_ENV: "development",
        PORT: "4001",
        ALLOWED_ORIGIN: baseURL,
        SSE_TOKEN_SECRET: sseTokenSecret,
      },
    },
  ],
});
