import { defineConfig, devices } from "@playwright/test";

/**
 * Read-only smoke test of a live deployment (default: production, peagc.vercel.app).
 * `npm run test:smoke`; admin pages need SMOKE_ADMIN_EMAIL / SMOKE_ADMIN_PASSWORD.
 * PW_CHROMIUM_EXECUTABLE points at a local browser when Playwright's own download cannot run.
 */
export default defineConfig({
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  retries: process.env.CI ? 1 : 0,
  testDir: "./e2e/smoke",
  timeout: 60_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.SMOKE_BASE_URL ?? "https://peagc.vercel.app",
    launchOptions: process.env.PW_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE } : {},
    locale: "th-TH",
    timezoneId: "Asia/Bangkok",
    // No trace or HTML report: the repository is public, and they would hold member data and the sign-in.
    trace: "off",
  },
});
