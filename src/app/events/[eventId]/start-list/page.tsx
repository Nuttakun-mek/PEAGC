import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { EventsPublicShell } from "@/components/events-public-shell";
import { card } from "@/components/ui/styles";
import { formatThaiDateLong } from "@/lib/display";
import { loadStartList } from "@/lib/events/start-list";

import { StartList } from "./start-list";

type PageProps = { params: Promise<{ eventId: string }> };

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const event = await loadStartList((await params).eventId);
  if (!event) return { robots: { follow: false, index: false }, title: "ไม่พบตารางก๊วน" };
  const title = `ก๊วนและเวลาออกตัว ${event.name}`;
  const description = `${formatThaiDateLong(event.eventDate)} · ${event.place}`;
  return { description, openGraph: { description, images: [`/events/${event.id}/opengraph-image`], title, url: `/events/${event.id}/start-list` }, title };
}

/** Who plays when and with whom, for anyone with the link. */
export default async function StartListPage({ params }: PageProps) {
  const event = await loadStartList((await params).eventId);
  if (!event) notFound();

  return (
    <EventsPublicShell>
      <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 print:hidden" href={`/events/${event.id}`}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        รายละเอียดกิจกรรม
      </Link>
      <header>
        <p className="text-sm font-medium text-ink-muted">ก๊วนและเวลาออกตัว</p>
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">{event.name}</h1>
        <p className="mt-1 text-base text-ink-muted">
          {formatThaiDateLong(event.eventDate)} · {event.place}
        </p>
      </header>
      {event.groups ? (
        <StartList groups={event.groups} />
      ) : (
        <p className={`${card} mt-4 text-center text-base text-ink-muted`} data-start-list-closed>
          ผู้จัดยังไม่ประกาศก๊วน ประกาศแล้วก๊วนและเวลาจะขึ้นที่หน้านี้
        </p>
      )}
    </EventsPublicShell>
  );
}
