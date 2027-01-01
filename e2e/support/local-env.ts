import { execSync } from "node:child_process";
import { createECDH } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The E2E flow writes data (sign-ups, approvals, links). It runs only against the local Supabase
 * stack (`npx supabase start`) and refuses any URL that is not this machine, so it can never reach
 * UAT or production even when .env.local points there.
 */

/** E2E_PORT: another port, e.g. when an unused one hangs instead of refusing (WSL mirrored networking). */
export const E2E_PORT = Number(process.env.E2E_PORT) || 3556;

export const E2E_BUILD_DIR = ".next-e2e";
/** Which settings a build made ahead was compiled with (scripts/e2e-build.mjs). */
export const E2E_BUILD_NOTE = `${E2E_BUILD_DIR}/e2e-build.json`;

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
/**
 * A throwaway TLS certificate for 127.0.0.1, so a Web Push spec can stand in for a push service
 * (web-push only talks https). The test server trusts it through NODE_EXTRA_CA_CERTS; nothing else
 * does. Made with openssl on first use and kept 30 days in the system temp folder.
 */
export function e2ePushTls() {
  const dir = path.join(os.tmpdir(), "peagc-e2e-push");
  const certPath = path.join(dir, "cert.pem");
  const keyPath = path.join(dir, "key.pem");
  const fresh = fs.existsSync(certPath) && fs.existsSync(keyPath) && Date.now() - fs.statSync(certPath).mtimeMs < 20 * 86_400_000;
  if (!fresh) {
    fs.mkdirSync(dir, { recursive: true });
    execSync(
      "openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout key.pem -out cert.pem",
      { cwd: dir, stdio: "ignore" },
    );
  }
  return { cert: fs.readFileSync(certPath), certPath, key: fs.readFileSync(keyPath) };
}

/** The daily jobs' secret on the local test server only (the jobs refuse calls without it). */
export const E2E_CRON_SECRET = "e2e-local-cron-secret";

/** The settings that are compiled into the pages. The server reads all others while it runs. */
export function e2ePublicEnv(port: number, stack: Pick<LocalStack, "apiUrl" | "publishableKey">): Record<string, string> {
  return {
    NEXT_PUBLIC_APP_ENV: "e2e",
    NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${port}`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    NEXT_PUBLIC_SUPABASE_URL: stack.apiUrl,
  };
}

/** True when the pages were built ahead (E2E_BUILT=1) for exactly this database and address. */
export function e2eBuiltAhead(env: Record<string, string>) {
  if (!process.env.E2E_BUILT || !fs.existsSync(E2E_BUILD_NOTE)) return false;
  const built = Object.entries(JSON.parse(fs.readFileSync(E2E_BUILD_NOTE, "utf8")) as Record<string, string>);
  return built.length > 0 && built.every(([key, value]) => env[key] === value);
}

export function e2eServerEnv(port: number): Record<string, string> {
  const stack = localStack();
  // A throwaway Web Push key pair for this run only (never a real one, never written down).
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const vapid = { privateKey: ecdh.getPrivateKey().toString("base64url"), publicKey: ecdh.getPublicKey().toString("base64url") };
  const blanked = Object.fromEntries([...envKeys(".env.local"), ...envKeys(".env")].map((key) => [key, ""]));
  return {
    ...blanked,
    AUTH_BYPASS_ENABLED: "false",
    CRON_SECRET: E2E_CRON_SECRET,
    NODE_EXTRA_CA_CERTS: e2ePushTls().certPath,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_SUBJECT: "https://peagc.e2e.test",
    ...e2ePublicEnv(port, stack),
    SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    SUPABASE_SECRET_KEY: stack.secretKey,
    SUPABASE_URL: stack.apiUrl,
  };
}
