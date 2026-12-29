import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, CalendarDays, Clock, ListOrdered, MapPin, Receipt, UserPlus, UsersRound } from "lucide-react";

import { CLUB_NAME } from "@/components/brand";
import { EventCourseTable } from "@/components/event-course-table";
import { EventsPublicShell } from "@/components/events-public-shell";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { getSessionUser } from "@/lib/auth/session";
import { formatFee, formatThaiDateLong, formatThaiDateTimeLong, formatThaiTime } from "@/lib/display";
import { usesEntryForm } from "@/lib/entries/labels";
import { entryFull, entryWindow } from "@/lib/entries/state";
import { type PublicEvent, eventSummary, leaderboardOpen, loadPublicEvent, sampleEventId, samplePublicEvent, venueText } from "@/lib/events/public";
import { appIcons } from "@/lib/icons";
import { eventStatusLabels } from "@/lib/labels";
import { hasSupabasePublicConfig, isAuthBypassEnabled } from "@/lib/supabase/env";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string }>;
};

/** Bypass preview (`?bypass=member` with AUTH_BYPASS_ENABLED) shows a sample event. */
async function loadEvent(eventId: string, bypass?: string) {
  if (bypass && isAuthBypassEnabled()) return { ...samplePublicEvent, id: eventId };
  return loadPublicEvent(eventId);
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const event = await loadEvent(eventId, query.bypass);
  if (!event) {
    return { robots: { follow: false, index: false }, title: "ไม่พบกิจกรรม" };
  }
  const how = usesEntryForm(event.entryMode) ? "เปิดรับสมัครแล้ว" : "สมัครได้ที่หน้าสมาชิก";
  const description = `${eventSummary(event)}${entryWindow(event) === "open" ? ` · ${how}` : ""}`;
  return {
    alternates: { canonical: `/events/${event.id}` },
    description,
    openGraph: {
      description,
      locale: "th_TH",
      siteName: CLUB_NAME,
      title: event.name,
      type: "website",
      url: `/events/${event.id}`,
    },
    title: event.name,
    twitter: { card: "summary_large_image", description, title: event.name },
  };
}

/** One line under the buttons: how to enter, or when. */
function signUpNote(event: PublicEvent, status: string, signedIn: boolean) {
  if (status === "not_yet") return `เปิดรับสมัคร ${formatThaiDateTimeLong(event.entryOpenAt)}`;
  if (status === "closed") return "ปิดรับสมัครแล้ว";
  if (status !== "open") return null;
  if (event.entryMode === "form_public") return "กรอกใบสมัครได้เลย ไม่ต้องมีบัญชี";
  if (event.entryMode === "form_members") return "สำหรับสมาชิกชมรม เข้าสู่ระบบก่อนกรอกใบสมัคร";
  return signedIn ? "สมัครในหน้าสมาชิก หัวข้อกิจกรรมออกรอบ" : "เข้าสู่ระบบสมาชิกก่อน แล้วสมัครในหัวข้อกิจกรรมออกรอบ";
}

export default async function PublicEventPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const event = await loadEvent(eventId, query.bypass);
  if (!event) notFound();

  const signedIn = hasSupabasePublicConfig() ? Boolean(await getSessionUser().catch(() => null)) : false;
  const byForm = usesEntryForm(event.entryMode) && event.entrySlug;
  // Events with a form open and close by their own times; the others by their status alone.
  const phase = byForm ? entryWindow(event) : event.status === "open" ? "open" : "closed";
  const status = event.status === "open" ? phase : event.status;
  const full = entryFull(event);
  const seatsLeft = event.capacity ? Math.max(0, event.capacity - event.seats) : null;
  const bypassQuery = query.bypass && isAuthBypassEnabled() ? `?bypass=${query.bypass}` : "";

  // What people come for stands first and is the main button: entering, and once the groups are out, those and the scores.
  const links = [
    ...(event.selectionPublished ? [{ href: `/events/${event.id}/results`, icon: appIcons.results, label: "ผลการคัดเลือก" }] : []),
    ...(leaderboardOpen(event)
      ? [{ href: `/events/${event.id}/leaderboard${bypassQuery}`, icon: ListOrdered, label: event.competitionStatus === "published" ? "ผลการแข่งขัน" : "ตารางคะแนนสด" }]
      : []),
    ...(event.pairingPublished ? [{ href: `/events/${event.id}/start-list`, icon: appIcons.pairing, label: "ดูก๊วนและเวลาออกตัว" }] : []),
  ];
  if (phase === "open") {
    const signUp = {
      href: byForm ? `/apply/${event.entrySlug}` : signedIn ? "/member#events" : "/login?next=/member%23events",
      icon: full ? appIcons.waitlist : UserPlus,
      label: full ? "ต่อคิวสำรอง" : "สมัคร",
    };
    if (event.pairingPublished) links.push(signUp);
    else links.unshift(signUp);
  }
  const [main, ...others] = links;
  if (byForm) others.push({ href: "/apply", icon: appIcons.search, label: "ดูสถานะใบสมัคร" });

  const rows: { icon: typeof CalendarDays; label: string; value: React.ReactNode }[] = [
    { icon: CalendarDays, label: "วันที่", value: formatThaiDateLong(event.eventDate) },
    { icon: Clock, label: "ออกรอบ", value: <span className="tabular-nums">{formatThaiTime(event.teeOffTime)}</span> },
    { icon: MapPin, label: "สนาม", value: venueText(event) },
    {
      icon: Receipt,
      label: "ค่าสมัคร",
      value: (
        <span className="tabular-nums">
          {byForm ? null : "สมาชิก "}
          <span className="font-semibold text-ink">{formatFee(event.memberPrice)}</span>
          {!byForm && event.guestPrice ? <> · แขก {formatFee(event.guestPrice)}</> : null}
        </span>
      ),
    },
  ];
  if (event.capacity) {
    rows.push({
      icon: UsersRound,
      label: "จำนวนรับ",
      value: (
        <span className="tabular-nums">
          รับ {event.capacity} คน
          {phase === "open" ? (full ? ` · เต็มแล้ว (คิวสำรอง ${event.waitlist} คน)` : ` · เหลือ ${seatsLeft} ที่`) : ""}
        </span>
      ),
    });
  }
  if (event.divisions.length) rows.push({ icon: appIcons.members, label: "ประเภท", value: event.divisions.join(" / ") });
  if (byForm && phase === "open" && event.entryCloseAt) {
    rows.push({ icon: CalendarClock, label: "ปิดรับสมัคร", value: <span className="tabular-nums">{formatThaiDateTimeLong(event.entryCloseAt)}</span> });
  }

  return (
    <EventsPublicShell>
      <article className={card}>
        <StatusBadge kind="event" status={status}>{status === "not_yet" ? "ยังไม่เปิดรับสมัคร" : (eventStatusLabels[status] ?? status)}</StatusBadge>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">{event.name}</h1>

        <dl className="mt-4 grid gap-3">
          {rows.map((row) => (
            <div className="flex items-start gap-3" key={row.label}>
              <row.icon className="mt-1 size-5 shrink-0 text-ink-subtle" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-sm font-medium text-ink-subtle">{row.label}</dt>
                <dd className="text-base text-ink">{row.value}</dd>
              </div>
            </div>
          ))}
        </dl>

        {event.includes ? (
          <p className="mt-4 rounded-lg bg-canvas px-4 py-3 text-base text-ink-muted">
            <span className="font-medium text-ink">รวมในค่าสมัคร:</span> {event.includes}
          </p>
        ) : null}
        {event.description ? <p className="mt-4 whitespace-pre-line text-base text-ink">{event.description}</p> : null}

        <div className="mt-6 grid gap-3 sm:flex sm:flex-wrap">
          {main ? (
            <Link className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} href={main.href}>
              <main.icon className="size-5" aria-hidden="true" />
              {main.label}
            </Link>
          ) : null}
          {others.map((link) => (
            <Link className={`${buttonClass("secondary", "lg")} w-full sm:w-auto`} href={link.href} key={link.href}>
              <link.icon className="size-5" aria-hidden="true" />
              {link.label}
            </Link>
          ))}
        </div>
        <p className="mt-3 text-sm text-ink-muted empty:hidden">{signUpNote(event, status, signedIn)}</p>
      </article>
      <div className="mt-4 empty:hidden">
        <EventCourseTable eventId={event.id} />
      </div>
      {eventId === sampleEventId ? <p className="mt-3 text-center text-sm text-ink-subtle">ข้อมูลตัวอย่าง</p> : null}
    </EventsPublicShell>
  );
}
