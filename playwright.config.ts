import { defineConfig, devices } from "@playwright/test";

/** Tests the production build against a throwaway database. Run `pnpm build` first. */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  globalTeardown: "./tests/e2e/teardown.ts",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3100", trace: "retain-on-failure" },
  webServer: { command: "pnpm exec tsx tests/e2e/server.ts", url: "http://localhost:3100/api/health", timeout: 90_000, reuseExistingServer: false },
});
