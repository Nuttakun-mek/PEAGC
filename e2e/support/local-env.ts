import { execSync } from "node:child_process";
import fs from "node:fs";

/**
 * The E2E flow writes data (sign-ups, approvals, links). It runs only against the local Supabase
 * stack (`npx supabase start`) and refuses any URL that is not this machine, so it can never reach
 * UAT or production even when .env.local points there.
 */

export type LocalStack = { apiUrl: string; dbUrl: string; publishableKey: string; secretKey: string };

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function assertLocal(url: string, label: string) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`E2E refused to run: ${label} points at ${host}, not this machine. Start the local stack with "npx supabase start".`);
  }
}

let cached: LocalStack | null = null;

/** Connection details of the local stack, read from the Supabase CLI. */
export function localStack(): LocalStack {
  if (cached) return cached;
  let raw: string;
  try {
    raw = execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    throw new Error('E2E needs the local Supabase stack. Run "npx supabase start" (and "npx supabase migration up --local").');
  }
  const status = JSON.parse(raw.slice(raw.indexOf("{"))) as Record<string, string>;
  const stack = {
    apiUrl: status.API_URL,
    dbUrl: status.DB_URL,
    publishableKey: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
    secretKey: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
  };
  assertLocal(stack.apiUrl, "the Supabase API");
  assertLocal(stack.dbUrl, "the database");
  cached = stack;
  return stack;
}

function envKeys(file: string) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => line.slice(0, line.indexOf("=")).replace(/^export\s+/, ""));
}

/**
 * Environment of the E2E dev server. Next.js loads .env.local itself but never overrides a
 * variable that is already set, so every key found there is set here: blank unless the local
 * stack provides a value. UAT keys and tokens therefore cannot leak into the test server.
 */
export function e2eServerEnv(port: number): Record<string, string> {
  const stack = localStack();
  const blanked = Object.fromEntries([...envKeys(".env.local"), ...envKeys(".env")].map((key) => [key, ""]));
  return {
    ...blanked,
    AUTH_BYPASS_ENABLED: "false",
    NEXT_PUBLIC_APP_ENV: "e2e",
    NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${port}`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    NEXT_PUBLIC_SUPABASE_URL: stack.apiUrl,
    SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    SUPABASE_SECRET_KEY: stack.secretKey,
    SUPABASE_URL: stack.apiUrl,
  };
}
