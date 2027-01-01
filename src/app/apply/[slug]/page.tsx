import { CalendarClock, CalendarX2, CheckCircle2, ExternalLink, Hourglass, LogIn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CLUB_NAME } from "@/components/brand";
import { EntryEventLines } from "@/components/entry/entry-event-lines";
import { EntryLastSent } from "@/components/entry/entry-last-sent";
import { EntryNotice } from "@/components/entry/entry-notice";
import { EntryWizard } from "@/components/entry/entry-wizard";
import { EventsPublicShell } from "@/components/events-public-shell";
import { PRIVACY_POLICY_DATE, PrivacyNoticeSections } from "@/components/privacy-notice";
import { PrivacyNoticeDialog } from "@/components/privacy-notice-dialog";
import { PromptPayPaymentCard } from "@/components/promptpay-payment-card";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { getSessionUser } from "@/lib/auth/session";
import { formatFee, formatThaiDate, formatThaiDateLong, formatThaiDateTimeLong, formatThaiTime } from "@/lib/display";
import { entryDraftKey } from "@/lib/entries/form-steps";
import { ENTRY_KEEP_DAYS, entryMessages } from "@/lib/entries/labels";
import { type EntryEvent, type EntryMember, loadEntryEvent, loadEntryPage } from "@/lib/entries/load";
import { bangkokDate, entryWindow } from "@/lib/entries/state";

type PageProps = {
  params: Promise<{ slug: string }>;
  /** `for=other`: a signed-in member fills in the form for somebody else. */
  searchParams: Promise<{ for?: string }>;
};

/** Title and text of the preview in chat groups; the picture is opengraph-image.tsx next to this file. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const event = await loadEntryEvent((await params).slug);
  if (!event) return { robots: { follow: false, index: false }, title: "ไม่พบหน้าสมัคร" };
  const phase = entryWindow(event);
  const description = [
    phase === "open" ? "เปิดรับสมัครแล้ว" : phase === "not_yet" ? `เปิดรับสมัคร ${formatThaiDateTimeLong(event.entryOpenAt)}` : "ปิดรับสมัครแล้ว",
    formatThaiDateLong(event.eventDate),
    event.teeOffTime ? `ออกรอบ ${formatThaiTime(event.teeOffTime)}` : null,
    event.place,
    `ค่าสมัคร ${formatFee(event.fee)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const title = `สมัคร ${event.name}`;
  return {
    alternates: { canonical: `/apply/${event.slug}` },
    description,
    openGraph: { description, locale: "th_TH", siteName: CLUB_NAME, title, type: "website", url: `/apply/${event.slug}` },
    // For whoever got the link, not for search engines.
    robots: { follow: false, index: false },
    title,
    twitter: { card: "summary_large_image", description, title },
  };
}

function MyEntryLink({ primary = false }: { primary?: boolean }) {
  return (
    <Link className={buttonClass(primary ? "primary" : "secondary", "lg")} href="/apply">
      ดูสถานะใบสมัคร
    </Link>
  );
}

/** Not open yet: when, and what to have at hand. */
function NotYet({ event }: { event: EntryEvent }) {
  return (
    <EntryNotice icon={CalendarClock} title="ยังไม่เปิดรับสมัคร" tone="info">
      <p>
        เปิดรับสมัคร <span className="font-semibold tabular-nums text-ink">{formatThaiDateTimeLong(event.entryOpenAt)}</span>
      </p>
      <p>เตรียมไว้ก่อนได้</p>
      <ul className="grid list-disc gap-1 pl-5">
        <li>รหัสพนักงาน และเบอร์โทร</li>
        <li>
          เลขสมาชิกสมาคมสโมสร{event.requireAssociation ? "" : " (ถ้ามี)"}
          {event.associationLookup ? (
            <a
              className="ml-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-600 underline-offset-2 hover:underline sm:min-h-0"
              href={event.associationLookup.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {event.associationLookup.label || "ค้นหาหมายเลขสมาชิก"}
              <ExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only">(เปิดหน้าใหม่)</span>
            </a>
          ) : null}
        </li>
        {event.fee > 0 && event.slipWithEntry ? <li>แอปธนาคารสำหรับโอนค่าสมัคร {formatFee(event.fee)} และแนบสลิป</li> : null}
      </ul>
    </EntryNotice>
  );
}

/** Members only: what this person still needs before they can enter. */
function MembersOnly({ here, member, signedIn }: { here: string; member: EntryMember | null; signedIn: boolean }) {
  if (!signedIn) {
    return (
      <EntryNotice
        actions={
          <>
            <Link className={buttonClass("primary", "lg")} href={`/login?next=${here}`}>
              <LogIn aria-hidden="true" className="size-5" />
              เข้าสู่ระบบ
            </Link>
            <Link className={buttonClass("secondary", "lg")} href="/login?mode=signup&next=/profile">
              สมัครสมาชิกชมรม
            </Link>
          </>
        }
        icon={LogIn}
        title="เข้าสู่ระบบก่อนสมัคร"
      >
        <p>รายการนี้รับเฉพาะสมาชิกชมรม เข้าสู่ระบบแล้วจะกลับมาที่หน้านี้เอง</p>
      </EntryNotice>
    );
  }
  const pending = member?.status === "pending_verification";
  const [title, body, action] = !member
    ? ["ต้องเป็นสมาชิกชมรมก่อน", "บัญชีนี้ยังไม่ได้สมัครสมาชิก กรอกใบสมัครสมาชิก รออนุมัติ แล้วกลับมาที่ลิงก์นี้", "สมัครสมาชิกชมรม"]
    : pending && member.returned
      ? ["ใบสมัครสมาชิกต้องแก้ไขก่อน", "เจ้าหน้าที่ส่งใบสมัครสมาชิกกลับมาให้แก้ไข แก้แล้วรออนุมัติ จากนั้นกลับมาที่ลิงก์นี้", "แก้ไขใบสมัครสมาชิก"]
      : pending
        ? ["รออนุมัติสมาชิกก่อน", "ใบสมัครสมาชิกของคุณอยู่ระหว่างตรวจ อนุมัติแล้วกลับมาที่ลิงก์นี้เพื่อสมัครแข่งขัน", "ดูใบสมัครสมาชิก"]
        : ["สถานะสมาชิกยังใช้สมัครไม่ได้", "รายการนี้รับเฉพาะสมาชิกที่ใช้งานอยู่ ติดต่อเจ้าหน้าที่ชมรมเพื่อตรวจสถานะสมาชิกของคุณ", "ดูข้อมูลสมาชิก"];
  return (
    <EntryNotice
      actions={
        <Link className={buttonClass("primary", "lg")} href="/profile">
          {action}
        </Link>
      }
      icon={Hourglass}
      title={title}
      tone="warning"
    >
      <p>{body}</p>
    </EntryNotice>
  );
}

/** /apply/<link name>: the page staff share. The event on top, then the form or why there is none now. */
export default async function ApplyPage({ params, searchParams }: PageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const [event, user] = await Promise.all([loadEntryEvent(slug), getSessionUser().catch(() => null)]);
  if (!event) notFound();
  if (event.entryMode === "member") redirect(`/events/${event.id}`);

  const { full, member, moduleOn, payTo, seatsLeft } = await loadEntryPage(event, user?.id ?? null);
  const here = `/apply/${event.slug}`;
  const anyone = event.entryMode === "form_public";
  const phase = entryWindow(event);
  const forOther = anyone && query.for === "other";
  const active = member?.status === "active";
  const asMember = member && active && !forOther;

  let content: React.ReactNode;
  if (event.status === "cancelled") {
    content = (
      <EntryNotice actions={<MyEntryLink primary />} icon={CalendarX2} title="กิจกรรมนี้ยกเลิกแล้ว" tone="danger">
        <p>ถ้าส่งใบสมัครไว้แล้ว ดูรายละเอียดและการคืนเงินได้ที่ใบสมัครของคุณ</p>
      </EntryNotice>
    );
  } else if (member?.entry && !forOther) {
    content = (
      <EntryNotice
        actions={
          <>
            <Link className={buttonClass("primary", "lg")} href={member.entry.path}>
              ดูใบสมัครของฉัน
            </Link>
            {anyone && phase === "open" && moduleOn ? (
              <Link className={buttonClass("secondary", "lg")} href={`${here}?for=other`}>
                สมัครให้คนอื่น
              </Link>
            ) : null}
          </>
        }
        icon={CheckCircle2}
        title="คุณสมัครรายการนี้แล้ว"
        tone="success"
      >
        <p>
          เลขที่ใบสมัคร <span className="font-semibold tabular-nums text-ink">{member.entry.ref}</span>
        </p>
      </EntryNotice>
    );
  } else if (phase === "closed") {
    content = (
      <EntryNotice actions={<MyEntryLink primary />} icon={CalendarX2} title="ปิดรับสมัครแล้ว">
        <p>ถ้าสมัครไว้แล้ว ดูสถานะได้ด้วยเลขที่ใบสมัครและเบอร์โทร</p>
      </EntryNotice>
    );
  } else if (!moduleOn) {
    content = (
      <EntryNotice actions={<MyEntryLink />} icon={CalendarX2} title="ยังสมัครไม่ได้ตอนนี้">
        <p>{entryMessages["module-disabled"]} ลองใหม่อีกครั้งภายหลัง</p>
      </EntryNotice>
    );
  } else if (phase === "not_yet") {
    content = <NotYet event={event} />;
  } else if (!anyone && !active) {
    content = <MembersOnly here={here} member={member} signedIn={Boolean(user)} />;
  } else {
    const linkClass = "font-semibold text-brand-600 underline underline-offset-4";
    content = (
      <>
        <EntryLastSent eventId={event.id} />
        {full ? (
          <StatusBanner className="mt-4" title="ที่นั่งเต็มแล้ว สมัครตอนนี้เข้าคิวสำรอง" tone="warning">
            ยังไม่ต้องโอนเงิน ถ้ามีคนถอน ชมรมจะเลื่อนให้ตามลำดับคิว
          </StatusBanner>
        ) : null}
        <div className="mt-5">
          <EntryWizard
            draftKey={entryDraftKey(event.id, asMember && user ? user.id : null)}
            event={{
              associationLookup: event.associationLookup,
              divisions: event.divisions,
              fee: event.fee,
              id: event.id,
              requireAssociation: event.requireAssociation,
              slug: event.slug,
              terms: event.terms,
            }}
            full={full}
            intro={
              forOther && active ? (
                <p className="rounded-lg bg-canvas px-4 py-3 text-base text-ink">
                  กำลังสมัครให้คนอื่น กรอกข้อมูลของคนนั้น{" "}
                  <Link className={linkClass} href={here}>
                    สมัครของตัวเอง
                  </Link>
                </p>
              ) : asMember && anyone ? (
                <p className="text-base text-ink-muted">
                  ระบบกรอกข้อมูลสมาชิกของคุณให้แล้ว ถ้าสมัครแทนคนอื่น กด{" "}
                  <Link className={linkClass} href={`${here}?for=other`}>
                    สมัครให้คนอื่น
                  </Link>
                </p>
              ) : !user ? (
                <p className="text-base text-ink-muted">
                  เป็นสมาชิกชมรมอยู่แล้ว{" "}
                  <Link className={linkClass} href={`/login?next=${here}`}>
                    เข้าสู่ระบบ
                  </Link>{" "}
                  ระบบจะกรอกชื่อและรหัสให้
                </p>
              ) : null
            }
            key={asMember ? "member" : "other"}
            member={asMember ? member.values : null}
            payment={payTo ? <PromptPayPaymentCard amount={event.fee} description={`ค่าสมัคร ${event.name}`} settings={payTo} /> : null}
            privacyNotice={
              // A div, not a p: the dialog inside holds headings and lists.
              <div>
                ชมรมใช้ข้อมูลนี้จัดการแข่งขัน ตาม{" "}
                <PrivacyNoticeDialog policyDate={formatThaiDate(PRIVACY_POLICY_DATE)} triggerLabel="ประกาศความเป็นส่วนตัว">
                  <PrivacyNoticeSections headingClassName="text-base" />
                </PrivacyNoticeDialog>{" "}
                ถ้าไม่ได้เป็นสมาชิกชมรม ชมรมจะลบข้อมูลของคุณ {ENTRY_KEEP_DAYS} วันหลังวันแข่งขัน
              </div>
            }
            today={bangkokDate(new Date())}
          />
        </div>
        <p className="mt-4 text-center text-base text-ink-muted">
          สมัครไว้แล้ว{" "}
          <Link className={`${linkClass} inline-flex min-h-11 items-center`} href="/apply">
            ดูสถานะใบสมัคร
          </Link>
        </p>
      </>
    );
  }

  const seats = event.capacity ? (full ? "เต็มแล้ว" : `เหลือ ${seatsLeft} ที่`) : null;
  return (
    <EventsPublicShell>
      <section className={card}>
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">{event.name}</h1>
        <div className="mt-3">
          <EntryEventLines event={event} seats={phase === "open" ? seats : null} />
        </div>
        {event.status === "cancelled" ? null : (
          <Link className={`${buttonClass("ghost")} -ml-4 mt-2`} href={`/events/${event.id}`}>
            รายละเอียดกิจกรรม
          </Link>
        )}
      </section>
      {content}
    </EventsPublicShell>
  );
}
