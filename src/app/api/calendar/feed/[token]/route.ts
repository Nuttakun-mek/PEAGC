import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

import { CALENDAR_CACHE_SECONDS, CALENDAR_NAME, CALENDAR_REFRESH_MINUTES, type CalendarFeedItem, calendarFeedEvents, calendarTokenFromPath } from "@/lib/hh69/learner-calendar";
import { buildIcs } from "@/lib/ics";
import { getSupabasePublicConfig, hasSupabasePublicConfig } from "@/lib/supabase/env";
import { logDbError } from "@/lib/supabase/errors";

// A member's own calendar link (/api/calendar/feed/<token>.ics), fetched by phone calendar apps
// without a login. The secret token is the only key: public.calendar_feed(token) returns that
// member's classes and nothing else, and is the only function the anonymous role may call here.

const notFound = () => new Response("ไม่พบปฏิทินนี้ ลิงก์อาจถูกเปลี่ยนแล้ว", { headers: { "Cache-Control": "no-store" }, status: 404 });

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = calendarTokenFromPath((await params).token);
  if (!token) return notFound();
  if (!hasSupabasePublicConfig()) return new Response("ยังไม่ได้ตั้งค่าระบบ", { status: 503 });

  const { publishableKey, url } = getSupabasePublicConfig();
  const anon = createClient(url, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await anon.rpc("calendar_feed", { feed_token: token });
  if (error) {
    logDbError("calendar.feed", error);
    return new Response("เปิดปฏิทินไม่สำเร็จ ลองใหม่ภายหลัง", { headers: { "Cache-Control": "no-store", "Retry-After": "300" }, status: 503 });
  }
  const feed = data as { items?: CalendarFeedItem[] } | null;
  if (!feed) return notFound();

  const body = buildIcs(calendarFeedEvents(feed.items ?? [], request.nextUrl.origin), { calendarName: CALENDAR_NAME, refreshMinutes: CALENDAR_REFRESH_MINUTES });
  return new Response(body, {
    headers: {
      // A few minutes, for this browser or app only: the link is personal.
      "Cache-Control": `private, max-age=${CALENDAR_CACHE_SECONDS}`,
      "Content-Disposition": 'inline; filename="peagc-lessons.ics"',
      "Content-Type": "text/calendar; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
  });
}
