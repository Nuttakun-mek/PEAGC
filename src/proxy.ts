import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // half-half-69 (public lesson sign-up, no login) is left out: ~500 phones poll its API every
    // 3 s, and running the session refresh first would turn every CDN hit into a function call.
    "/((?!_next/static|_next/image|favicon.ico|half-half-69(?:/|$)|api/half-half-69(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
