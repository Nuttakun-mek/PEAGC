// Builds the site for the browser tests ahead of time. On GitHub this runs while the database is
// still starting (.github/workflows/e2e.yml); with E2E_BUILT=1 the test server then only starts.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

import { E2E_BUILD_DIR, E2E_BUILD_NOTE, E2E_PORT, e2ePublicEnv } from "../e2e/support/local-env.ts";

// What every local Supabase starts with: public defaults of its command line tool. If a new version
// changes them, the test server sees that they differ from the running database and builds again.
const env = e2ePublicEnv(E2E_PORT, {
  apiUrl: "http://127.0.0.1:54321",
  publishableKey: "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH",
});

const build = spawnSync("npx", ["next", "build"], {
  env: { ...process.env, ...env, AUTH_BYPASS_ENABLED: "false", PEAGC_DIST_DIR: E2E_BUILD_DIR },
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);
fs.writeFileSync(E2E_BUILD_NOTE, JSON.stringify(env));
