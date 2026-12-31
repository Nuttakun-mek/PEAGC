// Builds the site for the browser tests ahead of time, with the same settings the test server gets
// (playwright.e2e.config.ts with E2E_BUILT=1 then only starts it). On GitHub this runs while the
// database is still starting; its keys can be read as soon as its first container is up.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import { E2E_PORT, e2eServerEnv } from "../e2e/support/local-env.ts";

const giveUp = Date.now() + 240_000;
let env;
while (!env) {
  try {
    env = e2eServerEnv(E2E_PORT);
  } catch (error) {
    if (Date.now() > giveUp) throw error;
    await sleep(500);
  }
}
const build = spawnSync("npx", ["next", "build"], { env: { ...process.env, ...env, PEAGC_DIST_DIR: ".next-e2e" }, stdio: "inherit" });
process.exit(build.status ?? 1);
