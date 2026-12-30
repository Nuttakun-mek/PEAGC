import type { NextRequest } from "next/server";

import { SCRIPT_POLICY_HEADER, isPageRequest, scriptPolicy } from "@/lib/security/script-policy";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  if (!isPageRequest(request.headers, request.nextUrl.pathname)) return updateSession(request);
  const policy = scriptPolicy(crypto.randomUUID().replaceAll("-", ""));
  // Next.js takes the nonce from the request and puts it on every script it writes into the page. It
  // reads this name first, and on Vercel the site-wide policy of next.config.ts is already there.
  request.headers.set("Content-Security-Policy", policy);
  const response = await updateSession(request);
  response.headers.set(SCRIPT_POLICY_HEADER, policy);
  return response;
}

export const config = {
  matcher: [
    // Public course sign-up (/enroll, the old /half-half-69 link and its API; no login) is left out:
    // ~500 phones poll its API every 3 s, and running the session refresh first would turn every
    // CDN hit into a function call.
    // The live standings (events/<id>/leaderboard/live) are public too, and every open board asks for them every 10 s.
    // api/csp-report only takes notes from browsers.
    // 149e9513-… is Vercel BotID's fixed script/challenge prefix (botid/client/core), routed by Vercel.
    "/((?!_next/static|_next/image|favicon.ico|events/[^/]+/leaderboard/live$|enroll(?:/|$)|half-half-69(?:/|$)|api/half-half-69(?:/|$)|api/csp-report$|149e9513-01fa-4fb0-aad4-566afd725d1b/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
