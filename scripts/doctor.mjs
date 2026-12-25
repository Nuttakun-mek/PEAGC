// Checks this machine before development: `npm run doctor`. Reads only, never prints secrets.
// `--quick` (runs before `npm run dev`) checks only what makes pages hang without an error.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

const quick = process.argv.includes("--quick");
const GB = 1024 ** 3;
let problems = 0;
const ok = (text) => quick || console.log(`  ok    ${text}`);
const warn = (text, fix) => {
  problems += 1;
  console.log(`  WARN  ${text}\n        -> ${fix}`);
};

// 1. Where the code lives: Windows drives are slow from WSL and mix two sets of native packages.
const isWsl = process.platform === "linux" && /microsoft/i.test(os.release());
const cwd = process.cwd();
if (process.platform === "win32") warn("Running on Windows", "Open Ubuntu and work in the WSL clone (README, One dev environment)");
else if (isWsl && /^\/mnt\/[a-z]\//.test(cwd)) warn(`Code is on a Windows drive (${cwd})`, "Use a clone under your WSL home, e.g. ~/code/PEAGC");
else ok(`code location ${cwd}`);

// 2. Memory shared by everything in WSL, Docker included.
const freeGb = os.freemem() / GB;
const totalGb = os.totalmem() / GB;
const memory = `${freeGb.toFixed(1)} GB free of ${totalGb.toFixed(1)} GB`;
if (freeGb < 2) warn(`Low memory: ${memory}`, "Stop other projects: npx supabase stop --project-id <name>, or raise Memory Size in WSL Settings");
else ok(`memory ${memory}`);

// 3. The Supabase that .env.local points at must answer. Requests to it have no timeout of their own.
// Same precedence as Next.js: a shell variable wins, then .env.development.local, .env.local, ...
function envValue(key) {
  if (process.env[key]) return process.env[key];
  for (const file of [".env.development.local", ".env.local", ".env.development", ".env"]) {
    if (!fs.existsSync(file)) continue;
    const line = fs.readFileSync(file, "utf8").split(/\r?\n/).find((entry) => entry.startsWith(`${key}=`));
    const value = line?.slice(key.length + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
    if (value) return value;
  }
}
const url = envValue("NEXT_PUBLIC_SUPABASE_URL");
if (!url) warn("NEXT_PUBLIC_SUPABASE_URL is not set", "cp .env.example .env.local and fill it in");
else {
  let host = "(invalid URL)";
  try {
    host = new URL(url).host;
    await fetch(new URL("/auth/v1/health", url), { signal: AbortSignal.timeout(4000) });
    ok(`Supabase answers at ${host}`);
  } catch {
    const local = /^(127\.0\.0\.1|localhost)(:|$)/.test(host);
    warn(`Supabase does not answer at ${host}`, local ? "npm run db:start" : "Check the network/VPN, or whether the Supabase project is paused");
  }
}

if (!quick) {
  // 4. Node version (same as CI).
  const wanted = fs.readFileSync(".nvmrc", "utf8").trim();
  if (process.versions.node.split(".")[0] !== wanted) warn(`Node ${process.versions.node}, CI uses ${wanted}`, `nvm install ${wanted} && nvm use`);
  else ok(`Node ${process.versions.node}`);

  // 5. Packages installed from both Windows and Linux into one folder.
  const swc = fs.existsSync("node_modules/@next") ? fs.readdirSync("node_modules/@next").filter((name) => name.startsWith("swc-")) : [];
  if (!swc.length) warn("Packages are not installed", "npm ci");
  else if (new Set(swc.map((name) => name.split("-")[1])).size > 1) warn("node_modules mixes Windows and Linux packages", "rm -rf node_modules .next && npm ci");
  else ok("node_modules");

  // 6. Supabase stacks of other projects take memory from this one.
  try {
    const names = execFileSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000 });
    const stacks = [...names.matchAll(/^supabase_db_(.+)$/gm)].map((match) => match[1]);
    const others = stacks.filter((name) => name !== "peagc");
    if (others.length) warn(`Other Supabase stacks running: ${others.join(", ")}`, `npx supabase stop --project-id ${others[0]} (keeps its data)`);
    else ok(`Supabase stacks running: ${stacks.join(", ") || "none"}`);
  } catch {
    console.log("  info  Docker is not running (needed only for db:start and test:e2e)");
  }
}

if (problems) console.log(`\n${problems} thing(s) to fix${quick ? " (npm run doctor for the full check)" : ""}.`);
else if (!quick) console.log("\nReady: npm run dev");
if (!quick && problems) process.exitCode = 1;
