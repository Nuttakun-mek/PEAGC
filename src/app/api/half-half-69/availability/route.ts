import { NextResponse, type NextRequest } from "next/server";

import { hh69Public } from "@/lib/hh69/db";

/**
 * GET /api/half-half-69/availability?cohort=<uuid> — seat counts for one published cohort, polled
 * every ~3 s by every open sign-up page (~500 at the opening minute).
 *
 * Runs at the origin on every request (no Next.js data cache: route handlers are uncached by
 * default, and force-dynamic keeps it that way); the Vercel CDN alone absorbs the load through
 * Vercel-CDN-Cache-Control (2 s fresh + 5 s stale-while-revalidate), while browsers must
 * revalidate every time. /api/half-half-69 is excluded from proxy.ts, so a CDN hit never starts a
 * function. Errors are never cached.
 */
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const cohortId = request.nextUrl.searchParams.get("cohort") ?? "";
  if (!UUID.test(cohortId)) {
    return NextResponse.json({ error: "invalid_cohort" }, { headers: noStore, status: 400 });
  }

  try {
    const { data, error } = await hh69Public().rpc("get_availability", { p_cohort_id: cohortId });
    if (error) {
      console.error("[hh69] availability failed:", error.code, error.message);
      return NextResponse.json({ error: "unavailable" }, { headers: noStore, status: 503 });
    }
    if (!data) {
      return NextResponse.json({ error: "not_found" }, { headers: noStore, status: 404 });
    }
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, max-age=0, must-revalidate",
        "Vercel-CDN-Cache-Control": "public, s-maxage=2, stale-while-revalidate=5",
      },
    });
  } catch (error) {
    console.error("[hh69] availability threw:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "unavailable" }, { headers: noStore, status: 503 });
  }
}
