import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { mustChangePassword, mustChangeRedirect } from "@/lib/auth/must-change";

import { getSupabasePublicConfig, hasSupabasePublicConfig } from "./env";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  if (!hasSupabasePublicConfig()) {
    return supabaseResponse;
  }

  const { url, publishableKey } = getSupabasePublicConfig();

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        supabaseResponse = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });

        Object.entries(headers).forEach(([key, value]) => {
          supabaseResponse.headers.set(key, value);
        });
      },
    },
  });

  const started = Date.now();
  const { data, error } = await supabase.auth.getClaims();
  if (error) {
    // An id in the address can be a key (an entrant's page, a group's score link): not for the log.
    const path = request.nextUrl.pathname.replace(/[0-9a-f-]{36}/gi, "…");
    console.error("[proxy] getClaims failed:", path, error.message, `${Date.now() - started}ms`);
  }

  // A member holding an admin-issued temporary password must pick a new one before anything else.
  const target = mustChangeRedirect(request.nextUrl.pathname, request.method, mustChangePassword(data?.claims?.app_metadata));
  if (target) {
    const redirect = NextResponse.redirect(new URL(target, request.url));
    supabaseResponse.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  return supabaseResponse;
}
