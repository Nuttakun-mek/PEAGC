import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, ChevronDown, Clock, Info, ListOrdered, type LucideIcon, MapPin, XCircle } from "lucide-react";

import { DataList } from "@/components/entry/entry-data-list";
import { EntryNotice } from "@/components/entry/entry-notice";
import { EntryGroupSection } from "@/components/entry-group-section";
import { EntryPaymentSection } from "@/components/entry-payment-section";
import { EntryResultSection } from "@/components/entry-result-section";
import { EntryScorecardSection } from "@/components/entry-scorecard-section";
import { EventCourseTable } from "@/components/event-course-table";
import { TermsBody } from "@/components/hh69/public-terms";
import { PlayerAnalysis } from "@/components/score-analysis-player";
import { MemberScoringProfile } from "@/components/score-analysis-profile";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { formatFee, formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { type ReviewStatus, usesEntryForm } from "@/lib/entries/labels";
import { type EntrySection, bangkokDate, entryPaymentState, entrySectionOrder, entrySituation, entryWindow } from "@/lib/entries/state";
import { isPairable } from "@/lib/events/pairing";
import { PUBLIC_EVENT_STATUSES, venueText } from "@/lib/events/public";
import { appIcons } from "@/lib/icons";
import { isUuid } from "@/lib/lessons/admin";
import { getClubModules } from "@/lib/modules-server";
import { needsRefund } from "@/lib/payments/refund";
import { type ScoringFormat, formatLabels } from "@/lib/scoring/engine";
import { mayTypeCard, parseScorerMode } from "@/lib/scoring/group-card";
import { linkPhase } from "@/lib/scoring/link-readiness";
import type { StatusTone } from "@/lib/status";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { nextStep } from "./next-step";

type PageProps = { params: Promise<{ registrationId: string }>; searchParams: Promise<{ bypass?: string }> };

export const dynamic = "force-dynamic";
export const metadata = { title: "การแข่งขันของฉัน" };

/** What the member's own account may read, in one query: the database rules decide. */
const ownColumns = `id, club_id, event_id, member_id, status, division, checked_in_at, created_at, members!inner(user_id),
  events(name, event_date, tee_off_time, venue, description, includes, status, archived_at, entry_mode, entry_slug, entry_open_at, entry_close_at, entry_terms, member_price,
    require_association, slip_with_entry, pairing_published_at, selection_enabled, selection_published_at, golf_courses(name, province)),
  event_entries(ref, review_status, review_reason),
  event_pairing_groups(group_no, tee_time, start_hole, scorer_registration_id),
  payment_records(status), verified_scores(id)`;

type OwnRow = {
  checked_in_at: string | null;
  club_id: string;
  created_at: string;
  division: string | null;
  event_entries: { ref: string; review_reason: string | null; review_status: ReviewStatus } | null;
  event_id: string;
  event_pairing_groups: { group_no: number; scorer_registration_id: string | null; start_hole: number; tee_time: string | null } | null;
  events: {
    archived_at: string | null;
    description: string | null;
    entry_close_at: string | null;
    entry_mode: string;
    entry_open_at: string | null;
    entry_slug: string | null;
    entry_terms: string | null;
    event_date: string;
    golf_courses: { name: string; province: string | null } | null;
    includes: string | null;
    member_price: number | string;
    name: string;
    pairing_published_at: string | null;
    require_association: boolean;
    selection_enabled: boolean;
    selection_published_at: string | null;
    slip_with_entry: boolean;
    status: string;
    tee_off_time: string | null;
    venue: string | null;
  } | null;
  id: string;
  member_id: string;
  payment_records: { status: string }[];
  status: string;
  verified_scores: { id: string }[];
};

/** What the member's account may not read: the key of the entry, and a competition before its results are out. */
type ServerRow = {
  event_entries: { access_token: string } | null;
  events: {
    competitions: { format: ScoringFormat | null; live_board_hidden: boolean; player_scoring: boolean; scorer_mode: string; status: string } | null;
  };
};

const toneIcons: Record<StatusTone, LucideIcon> = { danger: XCircle, info: Clock, neutral: Info, success: CheckCircle2, warning: AlertTriangle };

/** A failed read must not look like "no such entry": the error page offers to try again. */
function stopOn(error: Parameters<typeof logDbError>[1]) {
  if (!error) return;
  logDbError("member.event", error);
  throw new Error("could not read the entry");
}

function Shell({ children, title = "การแข่งขันของฉัน" }: { children: React.ReactNode; title?: string }) {
  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <Link className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href="/member">
          <ArrowLeft className="size-4" aria-hidden="true" />
          หน้าสมาชิก
        </Link>
        <h1 className="mt-2 break-words text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** A section like the others, folded: long, and read once rather than every day. */
function Fold({ children, icon: Icon, title }: { children: React.ReactNode; icon: LucideIcon; title: string }) {
  return (
    <details className="group rounded-xl border border-line bg-white shadow-card">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 text-h2 font-semibold text-ink">{title}</h2>
        <ChevronDown className="size-5 shrink-0 text-ink-subtle transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="grid gap-4 border-t border-line p-4 sm:p-5">{children}</div>
    </details>
  );
}

/**
 * Everything about one competition a member entered, on the form or with one press: where the entry
 * stands and what to do now, then the sections shared with the entrant's own page, the club's
 * announcement and the course. Only for the member it belongs to; it stays open as history.
 */
export default async function MemberEventPage({ params, searchParams }: PageProps) {
  const [{ registrationId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({ allowBypassRole: "member", nextPath: `/member/events/${registrationId}`, requiredRole: "member", searchParams: query });
  if (access.isBypass || !access.userId) {
    return (
      <Shell>
        <p className={`${card} mt-4 text-base text-ink-muted`}>หน้านี้ต้องเข้าสู่ระบบด้วยบัญชีสมาชิกจริง</p>
      </Shell>
    );
  }
  if (!isUuid(registrationId)) notFound();

  const supabase = await createClient();
  const own = await supabase
    .from("event_registrations")
    .select(ownColumns)
    .eq("id", registrationId)
    // Staff may read every entry of the club, so whose entry this is has to be asked as well.
    .eq("members.user_id", access.userId)
    .is("members.archived_at", null)
    .order("created_at", { ascending: false, referencedTable: "payment_records" })
    .maybeSingle();
  stopOn(own.error);
  const row = own.data as unknown as OwnRow | null;
  if (!row?.events) notFound();
  const { event_entries: entry, event_pairing_groups: pairing, events: event } = row;

  const admin = createAdminClient();
  const [modules, server, queue] = await Promise.all([
    getClubModules(supabase, row.club_id),
    admin
      .from("event_registrations")
      .select("event_entries(access_token), events(competitions(status, player_scoring, live_board_hidden, scorer_mode, format:rules->>format))")
      .eq("id", row.id)
      .single(),
    row.status === "waitlist"
      ? admin.from("event_registrations").select("id", { count: "exact", head: true }).eq("event_id", row.event_id).eq("status", "waitlist").lte("created_at", row.created_at)
      : null,
  ]);
  stopOn(server.error);
  if (!modules.events) {
    return (
      <Shell>
        <StatusBanner className="mt-4">ส่วนนี้ยังไม่เปิดให้บริการ ติดตามประกาศจากชมรม</StatusBanner>
      </Shell>
    );
  }
  const { event_entries: key, events: { competitions: competition } } = server.data as unknown as ServerRow;

  const today = bangkokDate(new Date());
  const archived = Boolean(event.archived_at);
  const byForm = usesEntryForm(event.entry_mode);
  const fee = Number(event.member_price);
  // An outing people sign up for with one press shows the group as soon as staff set it, like the member page.
  const groupShown = Boolean(event.pairing_published_at) || !byForm;
  const group = groupShown && pairing ? { no: pairing.group_no, startHole: pairing.start_hole, teeTime: pairing.tee_time } : null;
  const payment = entryPaymentState(row.payment_records.map((record) => record.status));
  const cardVerified = row.verified_scores.length > 0;
  const resultsPublished = competition?.status === "published" || Boolean(event.selection_enabled && event.selection_published_at);
  const situation = entrySituation({
    cardVerified,
    checkedIn: Boolean(row.checked_in_at),
    eventDate: event.event_date,
    // Kept as history: over, whatever its day was.
    eventStatus: archived ? "completed" : event.status,
    hasFee: fee > 0,
    inPublishedDraw: Boolean(group),
    needsReview: event.require_association,
    payment,
    registrationStatus: row.status,
    resultsPublished,
    // Entered with one press: there is no form for the club to check.
    reviewStatus: entry?.review_status ?? "approved",
    slipWithEntry: Boolean(entry) && event.slip_with_entry,
  });

  // The public pages show open, closed and finished events only.
  const publicOpen = !archived && PUBLIC_EVENT_STATUSES.includes(event.status);
  const publicHref = `/events/${row.event_id}`;
  // The same conditions as my_live_scoring in the database, which the score page asks again.
  const scoringOpen = isPairable(row.status) && !archived && competition?.status === "scoring" && competition.player_scoring && linkPhase(event.event_date, today) === "open";
  const typesOwnCard = mayTypeCard({ mode: parseScorerMode(competition?.scorer_mode), scorer: pairing?.scorer_registration_id ?? null }, row.id, row.id);
  const scoreHref = `/member/scoring?event=${row.event_id}`;

  const step = nextStep(situation, {
    cardVerified,
    checkedIn: Boolean(row.checked_in_at),
    correctHref: `/api/member/entry/${row.id}`,
    enterHref: byForm ? `/apply/${event.entry_slug}` : "/member#events",
    entryOpen: byForm
      ? entryWindow({ entryCloseAt: event.entry_close_at, entryOpenAt: event.entry_open_at, eventDate: event.event_date, status: event.status }) === "open"
      : event.status === "open" && event.event_date >= today,
    fee,
    group,
    onForm: Boolean(entry),
    payment,
    queuePlace: queue?.count || null,
    reason: entry?.review_reason ?? null,
    refund: needsRefund({ entryStatus: row.status, eventDate: event.event_date, eventStatus: event.status, paymentStatus: payment, today }) ? "due" : payment === "refunded" ? "done" : null,
    resultsExpected: !archived && (Boolean(competition) || event.selection_enabled),
    scoreHref,
    scoring: scoringOpen ? (typesOwnCard ? "mine" : "named") : null,
    today: event.event_date === today,
  });

  // The way to correct an entry is a redirect, not a page: a plain link, so that nothing fetches it ahead.
  const Action = step.action?.href.startsWith("/api/") ? "a" : Link;
  // The start list is not in here: EntryGroupSection leads to it.
  const boardHidden = competition?.player_scoring && competition.live_board_hidden;
  const links = [
    { href: `${publicHref}/results`, icon: appIcons.results, label: "ผลการแข่งขัน", show: resultsPublished },
    { href: `${publicHref}/leaderboard`, icon: ListOrdered, label: "ตารางคะแนนสด", show: competition?.status === "scoring" && !boardHidden && event.event_date <= today },
    { href: `${publicHref}/stats`, icon: appIcons.reports, label: "สถิติรายหลุม", show: competition?.status === "published" },
  ].filter((link) => publicOpen && link.show);
  // Nothing to do but wait for the day.
  const calendar = event.event_date > today && ["draw", "ready", "review", "slip_review", "waitlist"].includes(situation);
  const secondary = `${buttonClass("secondary", "lg")} w-full sm:w-auto`;

  const facts = [
    { icon: CalendarDays, label: "วันที่", value: formatThaiDateLong(event.event_date) },
    { icon: Clock, label: "เวลา", value: group?.teeTime ? `ออกตัว ${formatThaiTime(group.teeTime)}` : `ออกรอบ ${formatThaiTime(event.tee_off_time, "รอแจ้งเวลา")}` },
    { icon: MapPin, label: "สนาม", value: venueText({ courseName: event.golf_courses?.name ?? null, province: event.golf_courses?.province ?? null, venue: event.venue }) },
  ];

  const sections: Record<EntrySection, React.ReactNode> = {
    group: <EntryGroupSection key="group" registrationId={row.id} />,
    membership: null,
    payment: key ? <EntryPaymentSection key="payment" token={key.access_token} /> : null,
    result: (
      <Fragment key="result">
        <EntryResultSection registrationId={row.id} />
        <PlayerAnalysis registrationId={row.id} />
        {cardVerified ? <MemberScoringProfile memberId={row.member_id} /> : null}
      </Fragment>
    ),
    // The button on top may already lead to the score page.
    scorecard: <EntryScorecardSection hideButton={step.action?.href === scoreHref} key="scorecard" registrationId={row.id} />,
  };

  return (
    <Shell title={event.name}>
      <dl className="mt-2 grid gap-1 text-base text-ink-muted">
        {facts.map(({ icon: Icon, label, value }) => (
          <div className="flex items-start gap-2" key={label}>
            <dt>
              <Icon className="mt-1 size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
              <span className="sr-only">{label}</span>
            </dt>
            <dd className="min-w-0 break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div data-entry-state={situation}>
        <EntryNotice
          actions={
            step.action || links.length || calendar ? (
              <>
                {step.action ? (
                  <Action className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} href={step.action.href}>
                    {step.action.label}
                  </Action>
                ) : null}
                {links.map(({ href, icon: Icon, label }) => (
                  <Link className={secondary} href={href} key={href}>
                    <Icon className="size-5" aria-hidden="true" />
                    {label}
                  </Link>
                ))}
                {calendar ? (
                  <a className={secondary} download href={`/api/calendar/event/${row.id}`}>
                    <appIcons.calendar className="size-5" aria-hidden="true" />
                    เพิ่มลงปฏิทิน
                  </a>
                ) : null}
              </>
            ) : null
          }
          icon={toneIcons[step.tone]}
          title={step.title}
          tone={step.tone}
        >
          {[...step.text, ...(archived ? ["ชมรมเก็บกิจกรรมนี้เป็นประวัติแล้ว เปิดดูย้อนหลังได้"] : [])].map((line) => (
            <p className="whitespace-pre-line break-words tabular-nums" key={line}>
              {line}
            </p>
          ))}
        </EntryNotice>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4">
        {entrySectionOrder(situation).map((section) => sections[section])}

        <Fold icon={appIcons.events} title="รายละเอียดกิจกรรม">
          <DataList
            rows={[
              ["ค่าสมัคร", formatFee(fee)],
              ["รวมในค่าสมัคร", event.includes ?? ""],
              ["วิธีคิดคะแนน", competition?.format ? formatLabels[competition.format] : ""],
              ["ประเภทของคุณ", row.division ?? ""],
              ["เลขที่ใบสมัคร", entry?.ref ?? ""],
            ]}
          />
          {event.description ? <p className="whitespace-pre-line break-words text-base text-ink">{event.description}</p> : null}
        </Fold>
        {event.entry_terms?.trim() ? (
          <Fold icon={appIcons.rules} title="ประกาศจากชมรม">
            <TermsBody markdown={event.entry_terms} noun="ประกาศ" />
          </Fold>
        ) : null}
        <EventCourseTable eventId={row.event_id} />
      </div>
    </Shell>
  );
}
