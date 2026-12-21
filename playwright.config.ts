// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for the Guardrail web app.
 *
 * Run from an isolated copy of the repo (so the tests never touch the real
 * data/rules.json or data/activity_log.json):
 *
 *   npx playwright test
 *
 * The config starts `next dev` on port 3400 itself (or reuses one already
 * listening there). The checker tests call the real Fireworks model through
 * /api/check, so .env.local with FIREWORKS_API_KEY must be present and the
 * machine needs network access.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3400",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- -p 3400",
    url: "http://127.0.0.1:3400/api/health",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
