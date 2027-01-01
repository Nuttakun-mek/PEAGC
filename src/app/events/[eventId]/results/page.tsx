import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListOrdered } from "lucide-react";

import { CLUB_NAME } from "@/components/brand";
import { EventsPublicShell } from "@/components/events-public-shell";
import { ResultsTable } from "@/components/results-table";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateLong, formatThaiDateTime } from "@/lib/display";
import { leaderboardOpen, loadPublicEvent, samplePublicEvent, venueText } from "@/lib/events/public";
import { type PublicPick, loadPublicResults } from "@/lib/events/results";
import { appIcons } from "@/lib/icons";
import { isAuthBypassEnabled } from "@/lib/supabase/env";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string }>;
};

const loadEvent = (eventId: string, bypass?: string) => (bypass && isAuthBypassEnabled() ? { ...samplePublicEvent, id: eventId } : loadPublicEvent(eventId));

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const event = await loadEvent(eventId, query.bypass);
  if (!event) return { robots: { follow: false, index: false }, title: "ไม่พบผลการแข่งขัน" };
  const path = `/events/${event.id}/results`;
  const title = `ผลการแข่งขัน ${event.name}`;
  const description = `${formatThaiDateLong(event.eventDate)} · ${event.selectionPublished ? "ผลคัดเลือก " : ""}อันดับ สกอร์ และรางวัล`;
  // The event's own picture: a page that writes openGraph itself does not inherit it.
  const images = [`/events/${event.id}/opengraph-image`];
  return {
    alternates: { canonical: path },
    description,
    openGraph: { description, images, locale: "th_TH", siteName: CLUB_NAME, title, type: "website", url: path },
    title,
    twitter: { card: "summary_large_image", description, images, title },
  };
}

function PickList({ people, scoreLabel, title }: { people: PublicPick[]; scoreLabel?: string; title: string }) {
  if (!people.length) return null;
  return (
    <div>
      <p className="text-base font-semibold text-ink">
        {title} <span className="font-normal tabular-nums text-ink-muted">{people.length} คน</span>
      </p>
      <ol className="mt-1 divide-y divide-line">
        {people.map((person, index) => (
          <li className="flex items-baseline gap-3 py-2.5 text-base" key={index}>
            <span className="w-6 shrink-0 text-right tabular-nums text-ink-subtle">{index + 1}</span>
            <span className="min-w-0 flex-1 break-words font-medium text-ink">
              {person.name}
              {person.groupNo ? <span className="text-sm font-normal text-ink-muted"> ก๊วน {person.groupNo}</span> : null}
            </span>
            {person.score !== null ? (
              <span className="shrink-0 text-sm text-ink-muted">
                {scoreLabel} <span className="text-base font-semibold tabular-nums text-ink">{person.score}</span>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The result for everybody with the link: who was chosen, the ranking and the prizes, once announced. */
export default async function PublicResultsPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const [event, data] = await Promise.all([loadEvent(eventId, query.bypass), loadPublicResults(eventId)]);
  if (!event) notFound();

  const preview = Boolean(query.bypass) && isAuthBypassEnabled();
  const search = preview ? `?bypass=${query.bypass}` : "";
  const failed = !data && !preview;
  const eventHref = `/events/${event.id}${search}`;
  const boardLink = leaderboardOpen(event) ? (
    <Link className={`${buttonClass("secondary", "lg")} w-full sm:w-auto`} href={`/events/${event.id}/leaderboard${search}`}>
      <ListOrdered className="size-5" aria-hidden="true" />
      {event.competitionStatus === "published" ? "ตารางคะแนนเต็ม" : "ตารางคะแนนสด"}
    </Link>
  ) : null;
  const { prizes, results, selection } = data ?? { prizes: [], results: null, selection: null };
  const MembersIcon = appIcons.members;
  const ResultsIcon = appIcons.results;
  const AwardsIcon = appIcons.awards;
  const StatsIcon = appIcons.reports;
  const sectionTitle = "flex items-center gap-2 text-h2 font-semibold text-ink";

  return (
    <EventsPublicShell>
      <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href={eventHref}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        รายละเอียดกิจกรรม
      </Link>
      <header className="mt-1">
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">ผล {event.name}</h1>
        <p className="mt-1 text-base text-ink-muted">
          {formatThaiDateLong(event.eventDate)} · {venueText(event)}
        </p>
      </header>

      {!selection?.length && !results && !prizes.length ? (
        <section className={`${card} mt-4 text-center`}>
          <h2 className="text-h2 font-semibold text-ink">{failed ? "โหลดผลไม่สำเร็จ" : "ยังไม่ประกาศผล"}</h2>
          <p className="mt-1 text-base text-ink-muted">
            {failed ? "ลองโหลดหน้านี้ใหม่อีกครั้ง" : "ผลจะขึ้นที่หน้านี้ทันทีที่ผู้จัดประกาศ เก็บลิงก์นี้ไว้เปิดดูอีกครั้งได้เลย"}
          </p>
          <div className="mt-4 grid justify-center gap-3 sm:flex">
            <Link className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} href={eventHref}>ดูรายละเอียดกิจกรรม</Link>
            {boardLink}
          </div>
        </section>
      ) : null}

      {selection?.length ? (
        <section aria-labelledby="selection-title" className={`${card} mt-4 grid gap-5`}>
          <h2 className={sectionTitle} id="selection-title">
            <MembersIcon className="size-5 text-ink-subtle" aria-hidden="true" /> ผู้ผ่านการคัดเลือก
          </h2>
          {selection.map((division) => (
            <div className="grid gap-4" data-selection={division.name} key={division.name}>
              {division.name ? <h3 className="border-b border-line pb-1 text-h3 font-semibold text-brand-600">{division.name}</h3> : null}
              <PickList people={division.selected} scoreLabel={results?.label} title="ตัวจริง" />
              <PickList people={division.reserve} scoreLabel={results?.label} title="ตัวสำรอง" />
            </div>
          ))}
        </section>
      ) : null}

      {results?.tables.length ? (
        <section aria-labelledby="ranking-title" className="mt-4 overflow-hidden rounded-xl border border-line bg-white shadow-card">
          <div className="p-4 sm:p-5">
            <h2 className={sectionTitle} id="ranking-title">
              <ResultsIcon className="size-5 text-ink-subtle" aria-hidden="true" /> อันดับและสกอร์
            </h2>
            <p className="mt-1 text-sm text-ink-muted">ประกาศผล {formatThaiDateTime(results.publishedAt)} · กดหัวตารางเพื่อเรียงลำดับ</p>
          </div>
          {results.tables.map((table) => (
            <div key={table.name}>
              {table.name ? <h3 className="px-4 pb-2 pt-3 text-h3 font-semibold text-brand-600 sm:px-5">{table.name}</h3> : null}
              <ResultsTable label={`อันดับและสกอร์ ${table.name}`.trim()} rows={table.rows} scoreLabel={results.heading} />
            </div>
          ))}
        </section>
      ) : null}

      {prizes.length ? (
        <section aria-labelledby="prizes-title" className={`${card} mt-4`}>
          <h2 className={sectionTitle} id="prizes-title">
            <AwardsIcon className="size-5 text-gold-700" aria-hidden="true" /> รางวัล
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {prizes.map((prize, index) => (
              <li className="flex flex-wrap items-baseline justify-between gap-x-3 py-2" key={index}>
                <span className="text-base text-ink-muted">{prize.title}</span>
                <span className="text-base font-semibold text-ink">{prize.winner}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {selection?.length || results ? (
        <div className="mt-5 grid gap-3 sm:flex">
          {boardLink}
          {results ? (
            <Link className={`${buttonClass("secondary", "lg")} w-full sm:w-auto`} href={`/events/${event.id}/stats${search}`}>
              <StatsIcon className="size-5" aria-hidden="true" />
              สถิติรายหลุม
            </Link>
          ) : null}
        </div>
      ) : null}
    </EventsPublicShell>
  );
}
