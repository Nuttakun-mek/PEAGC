import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Public course sign-up (/enroll, the old /half-half-69 link and its API; no login) is left out:
    // ~500 phones poll its API every 3 s, and running the session refresh first would turn every
    // CDN hit into a function call.
    // The live standings (events/<id>/leaderboard/live) are public too, and every open board asks for them every 10 s.
    // 149e9513-… is Vercel BotID's fixed script/challenge prefix (botid/client/core), routed by Vercel.
    "/((?!_next/static|_next/image|favicon.ico|events/[^/]+/leaderboard/live$|enroll(?:/|$)|half-half-69(?:/|$)|api/half-half-69(?:/|$)|149e9513-01fa-4fb0-aad4-566afd725d1b/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
