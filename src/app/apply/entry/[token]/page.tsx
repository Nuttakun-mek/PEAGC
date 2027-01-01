import { CalendarX2, CheckCircle2, CircleX, Clock, type LucideIcon, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";

import { EntryCorrectionForm } from "@/components/entry/entry-correction-form";
import { EntryDataList } from "@/components/entry/entry-data-list";
import { EntryEventLines } from "@/components/entry/entry-event-lines";
import { EntryNotice } from "@/components/entry/entry-notice";
import { EntrySteps } from "@/components/entry/entry-steps";
import { EntryWithdrawForm } from "@/components/entry/entry-withdraw-form";
import { EntryGroupSection } from "@/components/entry-group-section";
import { EntryMembershipSection } from "@/components/entry-membership-section";
import { EntryPaymentSection } from "@/components/entry-payment-section";
import { EntryResultSection } from "@/components/entry-result-section";
import { EntryScorecardSection } from "@/components/entry-scorecard-section";
import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import { EventsPublicShell } from "@/components/events-public-shell";
import { TermsBody } from "@/components/hh69/public-terms";
import { MemberSection } from "@/components/member-section";
import { PlayerAnalysis } from "@/components/score-analysis-player";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTimeLong } from "@/lib/display";
import { entryMessages } from "@/lib/entries/labels";
import { loadEntry } from "@/lib/entries/load";
import { entryNow } from "@/lib/entries/now";
import { type EntrySection, type EntrySituation, entrySectionOrder, entrySituation, entrySteps, entryWindow, entryWithdrawal } from "@/lib/entries/state";
import { appIcons } from "@/lib/icons";

// Opened by its link alone, so the link must not travel: other sites learn our domain at most (a
// plain form post needs that much), no search engine, no title that says whose entry this is, never cached.
export const metadata: Metadata = { referrer: "strict-origin", robots: { follow: false, index: false }, title: "ใบสมัครของฉัน" };
export const dynamic = "force-dynamic";

const icons: Record<EntrySituation, LucideIcon> = {
  awaiting_results: Clock,
  draw: CheckCircle2,
  event_cancelled: CalendarX2,
  no_show: CircleX,
  over: CalendarX2,
  pay: appIcons.payments,
  pay_again: appIcons.payments,
  playing: appIcons.events,
  ready: appIcons.pairing,
  rejected: CircleX,
  results: appIcons.results,
  returned: Pencil,
  review: Clock,
  slip_review: Clock,
  waitlist: appIcons.waitlist,
  withdrawn: CircleX,
};

/** The entry has ended; the steps would only show what will not happen. */
const ended: EntrySituation[] = ["event_cancelled", "no_show", "over", "rejected", "withdrawn"];

/** ส่งแล้ว: everything about one entry, for people without an account. */
export default async function EntryPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ status?: string }> }) {
  const [{ token }, { status }] = await Promise.all([params, searchParams]);
  const entry = await loadEntry(token);
  if (!entry || entry.erased) notFound();

  const { event } = entry;
  const progress = { ...entry, hasFee: event.fee > 0, needsReview: event.requireAssociation, slipWithEntry: event.slipWithEntry };
  const situation = entrySituation({ ...progress, eventDate: event.eventDate, eventStatus: event.status });
  const now = entryNow(situation, { ...entry, fee: event.fee });
  const withdrawal = entryWithdrawal(situation, entry);
  const message = status ? entryMessages[status] : undefined;
  const { registrationId } = entry;

  const sections: Record<EntrySection, React.ReactNode> = {
    group: <EntryGroupSection registrationId={registrationId} />,
    membership: <EntryMembershipSection token={token} />,
    payment: <EntryPaymentSection token={token} />,
    result: (
      <>
        <EntryResultSection registrationId={registrationId} />
        <PlayerAnalysis registrationId={registrationId} />
      </>
    ),
    scorecard: <EntryScorecardSection registrationId={registrationId} />,
  };

  return (
    <EventsPublicShell>
      {message ? (
        <StatusBanner floating tone={status === "entry-sent-no-slip" ? "error" : status === "entry-sent-queue" ? "warning" : toneForStatus(status)}>
          {message}
        </StatusBanner>
      ) : null}

      <section className={card}>
        <p className="text-sm font-medium text-ink-muted">ใบสมัครแข่งขัน</p>
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">{event.name}</h1>
        <div className="mt-2">
          <EntryEventLines event={event} />
        </div>
        <div className="mt-4 rounded-lg bg-canvas px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div>
              <p className="text-sm font-medium text-ink-muted">เลขที่ใบสมัคร</p>
              <p className="text-display font-semibold tracking-wide tabular-nums text-brand-600" data-entry-ref>
                {entry.ref}
              </p>
            </div>
            <EventsCopyLinkButton label="คัดลอกลิงก์ใบสมัคร" path={`/apply/entry/${token}`} title="ใบสมัครแข่งขัน" />
          </div>
          <p className="mt-2 text-sm text-ink-muted">
            <span className="font-semibold text-ink">เก็บเลขนี้ไว้</span> ความคืบหน้าทุกอย่างขึ้นที่หน้านี้ ชมรมไม่ส่ง SMS หรืออีเมล กลับมาได้ด้วยลิงก์นี้ หรือที่หน้า{" "}
            <Link className="font-semibold text-brand-600 underline underline-offset-4" href="/apply">
              ดูสถานะใบสมัคร
            </Link>{" "}
            ด้วยเลขนี้กับเบอร์โทร
          </p>
        </div>
      </section>

      {ended.includes(situation) ? null : (
        <div className="mt-5">
          <EntrySteps steps={entrySteps(progress)} />
        </div>
      )}

      <div data-entry-now={situation}>
        <EntryNotice
          actions={
            situation === "withdrawn" && entry.eventPage && entryWindow(event) === "open" ? (
              <Link className={buttonClass("primary", "lg")} href={`/apply/${event.slug}`}>
                สมัครใหม่
              </Link>
            ) : null
          }
          icon={icons[situation]}
          title={now.title}
          tone={now.tone}
        >
          {entry.reviewReason && (situation === "returned" || situation === "rejected") ? (
            <p className="whitespace-pre-line rounded-lg bg-canvas px-4 py-3 text-ink">
              <span className="font-semibold">{situation === "returned" ? "สิ่งที่ต้องแก้: " : "เหตุผล: "}</span>
              {entry.reviewReason}
            </p>
          ) : null}
          <p>{now.body}</p>
          {situation === "returned" ? (
            <EntryCorrectionForm
              event={{ associationLookup: event.associationLookup, divisions: event.divisions, requireAssociation: event.requireAssociation }}
              linked={entry.linked}
              token={token}
              values={entry.values}
            />
          ) : null}
        </EntryNotice>
      </div>

      <div className="mt-4 grid gap-4">
        {entrySectionOrder(situation).map((key) => (
          <Fragment key={key}>{sections[key]}</Fragment>
        ))}

        {entry.eventPage ? (
          <MemberSection icon={appIcons.events} id="event" title="รายละเอียดการแข่งขัน">
            <div className="grid gap-3">
              {event.terms ? (
                <MoreSettings hint={entry.termsChanged ? "แก้ไขหลังจากคุณสมัคร อ่านอีกครั้ง" : "อ่านอีกครั้งได้ที่นี่"} title="ประกาศจากชมรม">
                  <TermsBody markdown={event.terms.markdown} noun="ประกาศ" />
                </MoreSettings>
              ) : null}
              <Link className={`${buttonClass("secondary")} w-full sm:w-fit`} href={`/events/${event.id}`}>
                ดูหน้ากิจกรรม
              </Link>
            </div>
          </MemberSection>
        ) : null}

        <MemberSection description={<span className="tabular-nums">ส่งเมื่อ {formatThaiDateTimeLong(entry.sentAt)}</span>} icon={appIcons.enroll} id="entry" title="ข้อมูลในใบสมัคร">
          {situation === "returned" ? null : <EntryDataList values={entry.values} />}
          {withdrawal ? (
            <div className="mt-4 grid gap-2 text-sm text-ink-muted">
              {situation === "returned" ? null : <p>ข้อมูลไม่ถูกต้อง ติดต่อเจ้าหน้าที่ชมรมเพื่อแก้ไข</p>}
              <p>{withdrawal === "self" ? "ไปแข่งไม่ได้แล้ว ถอนใบสมัครเพื่อให้คนอื่นได้ที่นั่ง" : "ต้องการยกเลิก ติดต่อเจ้าหน้าที่ชมรม แจ้งเลขที่ใบสมัคร ถอนเองไม่ได้แล้วเพราะส่งสลิปแล้ว"}</p>
              {withdrawal === "self" ? <EntryWithdrawForm token={token} /> : null}
            </div>
          ) : null}
        </MemberSection>
      </div>
    </EventsPublicShell>
  );
}
