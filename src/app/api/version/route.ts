import { NextResponse } from "next/server";

/**
 * Which commit this deployment runs. The post-deploy smoke test waits until production answers
 * with the pushed commit, so it never checks a preview or the previous build by mistake.
 * Route handlers are not cached by default (see node_modules/next/dist/docs route-handlers).
 */
export function GET() {
  return NextResponse.json(
    { commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null, env: process.env.VERCEL_ENV ?? "local" },
    { headers: { "cache-control": "no-store" } },
  );
}
