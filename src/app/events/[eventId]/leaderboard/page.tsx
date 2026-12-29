import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { EventsLiveBoard } from "@/components/events-live-board";
import { EventsPublicShell } from "@/components/events-public-shell";
import { EventsScoreScreen } from "@/components/events-score-screen";
import { QrCode } from "@/components/ui/qr-code";
import { card } from "@/components/ui/styles";
import { publicOrigin } from "@/lib/auth/recovery";
import { formatThaiDateLong } from "@/lib/display";
import { loadPublicEvent, loadPublicLeaderboard, sampleEventId, samplePublicEvent } from "@/lib/events/public";
import { pickSection } from "@/lib/scoring/board-view";
import { formatLabels } from "@/lib/scoring/engine";
import { isAuthBypassEnabled } from "@/lib/supabase/env";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; flight?: string; view?: string }>;
};

export const dynamic = "force-dynamic";

function bypassOn(bypass?: string) {
  return Boolean(bypass) && isAuthBypassEnabled();
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const event = bypassOn(query.bypass) ? samplePublicEvent : await loadPublicEvent(eventId);
  if (!event) return { robots: { follow: false, index: false }, title: "ไม่พบตารางคะแนน" };
  const title = `ตารางคะแนน ${event.name}`;
  const description = `${formatThaiDateLong(event.eventDate)} · อันดับและสกอร์ล่าสุด`;
  // A page's own openGraph replaces the event's, picture included.
  return { description, openGraph: { description, images: [`/events/${eventId}/opengraph-image`], title, url: `/events/${event.id}/leaderboard` }, title };
}

/** The public leaderboard; `?view=screen` is the same board for the clubhouse TV. */
export default async function PublicLeaderboardPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const bypass = bypassOn(query.bypass);
  const [event, board] = bypass
    ? [{ ...samplePublicEvent, id: eventId }, await loadPublicLeaderboard(sampleEventId)]
    : await Promise.all([loadPublicEvent(eventId), loadPublicLeaderboard(eventId)]);
  if (!event) notFound();

  const search = bypass ? `bypass=${query.bypass}` : "";
  const eventHref = `/events/${event.id}${search ? `?${search}` : ""}`;

  if (board && query.view === "screen") {
    const list = await headers();
    const origin = publicOrigin(list.get("x-forwarded-host") ?? list.get("host"), list.get("x-forwarded-proto"));
    return (
      <EventsScoreScreen
        eventId={event.id}
        first={board}
        name={event.name}
        qr={<QrCode className="max-h-[15vh] max-w-[15vh]" label="ตารางคะแนนบนมือถือ" size={240} value={`${origin}/events/${event.id}/leaderboard`} />}
      />
    );
  }

  return (
    <EventsPublicShell>
      <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 sm:min-h-0" href={eventHref}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        รายละเอียดกิจกรรม
      </Link>
      <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">{event.name}</h1>
      <p className="mt-1 text-base text-ink-muted">
        {formatThaiDateLong(event.eventDate)}
        {board ? ` · ${formatLabels[board.format]}` : ""}
      </p>
      {board ? (
        <EventsLiveBoard eventId={event.id} first={board} search={search} section={pickSection(board.sections, query.flight)?.key ?? ""} />
      ) : (
        <p className={`${card} mt-4 text-center text-base text-ink-muted`}>ตารางคะแนนจะเปิดเมื่อเริ่มการแข่งขัน</p>
      )}
    </EventsPublicShell>
  );
}
