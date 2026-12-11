import { defineConfig } from "@playwright/test";
import { assertE2eUsesTestDatabase } from "./tests/e2e/e2e-db-guard";

// Hard guard: refuse to even load Playwright config if env points to asset_bank
assertE2eUsesTestDatabase(process.env);

const baseURL = process.env.E2E_BASE_URL || "http://127.0.0.1:3105";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"]],
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    headless: true,
    acceptDownloads: true,
    trace: "retain-on-failure",
  },
});
