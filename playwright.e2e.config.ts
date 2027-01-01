import { defineConfig, devices } from "@playwright/test";

import { E2E_BUILD_DIR, E2E_PORT as PORT, e2eBuiltAhead, e2eServerEnv } from "./e2e/support/local-env";

/**
 * End-to-end flows that write data. They run only against the local Supabase stack
 * (`npx supabase start`, `npx supabase migration up --local`) and a dev server started here on its
 * own port with local keys; see e2e/support/local-env.ts for the guard. `npm run test:e2e`.
 */
const env = e2eServerEnv(PORT);

export default defineConfig({
  expect: { timeout: 20_000 },
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: false,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  testDir: "./e2e/flows",
  timeout: 180_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    launchOptions: process.env.PW_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE } : {},
    locale: "th-TH",
    navigationTimeout: 90_000,
    timezoneId: "Asia/Bangkok",
    trace: "retain-on-failure",
  },
  // A production build, not `next dev`: closer to what users get, and the dev server's first
  // compile of a route was slow and once answered 404 for /admin/members. On GitHub the build is
  // made ahead, while the database starts (scripts/e2e-build.mjs).
  webServer: {
    command: `${e2eBuiltAhead(env) ? "" : "npx next build && "}npx next start -H 127.0.0.1 -p ${PORT}`,
    env: { ...env, PEAGC_DIST_DIR: E2E_BUILD_DIR },
    reuseExistingServer: false,
    stdout: "ignore",
    timeout: 600_000,
    url: `http://127.0.0.1:${PORT}/login`,
  },
  workers: 1,
});
