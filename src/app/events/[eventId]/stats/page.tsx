import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListOrdered } from "lucide-react";

import { EventsPublicShell } from "@/components/events-public-shell";
import { HolesAnalysis } from "@/components/score-analysis-holes";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateLong } from "@/lib/display";
import { leaderboardOpen, loadPublicEvent, samplePublicEvent } from "@/lib/events/public";
import { analyseHoles, hardestFirst, printedRules } from "@/lib/scoring/analysis";
import { loadEventField } from "@/lib/scoring/analysis-load";
import { isAuthBypassEnabled } from "@/lib/supabase/env";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string }>;
};

const loadEvent = (eventId: string, bypass?: string) => (bypass && isAuthBypassEnabled() ? { ...samplePublicEvent, id: eventId } : loadPublicEvent(eventId));

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const event = await loadEvent(eventId, query.bypass);
  if (!event) return { robots: { follow: false, index: false }, title: "ไม่พบสถิติ" };
  const title = `สถิติรายหลุม ${event.name}`;
  const description = `${formatThaiDateLong(event.eventDate)} · หลุมไหนยาก หลุมไหนง่าย จากสกอร์ของทุกคน`;
  const images = [`/events/${event.id}/opengraph-image`];
  return { description, openGraph: { description, images, title, url: `/events/${event.id}/stats` }, title };
}

/** How hard every hole played, for everybody with the link: no names, and open exactly when the leaderboard is. */
export default async function PublicStatsPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const [event, field] = await Promise.all([loadEvent(eventId, query.bypass), loadEventField(eventId)]);
  if (!event) notFound();

  const search = query.bypass && isAuthBypassEnabled() ? `?bypass=${query.bypass}` : "";
  const open = leaderboardOpen(event);
  const holes = open && field && !field.hidden ? analyseHoles(field.rules, field.cards) : [];
  // One or two groups say nothing about the course, and would give their own scores away here.
  const enough = hardestFirst(holes).length > 0;

  return (
    <EventsPublicShell>
      <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href={`/events/${event.id}${search}`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        รายละเอียดกิจกรรม
      </Link>
      <header className="mt-1">
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">สถิติรายหลุม {event.name}</h1>
        <p className="mt-1 text-base text-ink-muted">{formatThaiDateLong(event.eventDate)}</p>
      </header>

      {field && enough ? (
        <>
          <p className="mb-3 mt-2 text-sm tabular-nums text-ink-muted" data-stats-count>
            คิดจากการ์ดที่ยืนยันแล้ว {field.cards.length} จาก {field.players} ใบ
          </p>
          <HolesAnalysis holes={holes} teeName={printedRules(field.rules, field.cards).teeName} />
        </>
      ) : (
        <p className={`${card} mt-4 text-center text-base text-ink-muted`} data-stats-closed>
          {!open
            ? "สถิติจะเปิดเมื่อเริ่มการแข่งขัน"
            : field?.hidden
              ? "ผู้จัดปิดผลสดไว้ รอลุ้นตอนประกาศผล"
              : "การ์ดที่ยืนยันแล้วยังน้อย สถิติจะขึ้นเมื่อมีสกอร์มากพอ"}
        </p>
      )}

      {open ? (
        <Link className={`${buttonClass("secondary", "lg")} mt-5 w-full sm:w-auto`} href={`/events/${event.id}/leaderboard${search}`}>
          <ListOrdered className="size-5" aria-hidden="true" />
          ตารางคะแนน
        </Link>
      ) : null}
    </EventsPublicShell>
  );
}
