import { NextResponse } from "next/server";

/**
 * GET /api/half-half-69/now — the server clock, so the sign-up countdown follows the server and
 * not the phone. Never cached anywhere (force-dynamic + no-store), or the time would be stale.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ now: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
