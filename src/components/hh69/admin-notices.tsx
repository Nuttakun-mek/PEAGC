import Link from "next/link";
import { Megaphone, Phone } from "lucide-react";

import { Hh69NoticeForm } from "@/components/hh69/admin-notice-form";
import { hh69SectionTitle } from "@/components/hh69/admin-ui";
import { LessonsAdminDialog } from "@/components/lessons-admin-dialog";
import { buttonClass } from "@/components/ui/styles";
import { formatPhone, formatThaiDateTime, phoneHref } from "@/lib/display";
import { hh69AdminRoundLabel, hh69ApplicantName } from "@/lib/hh69/admin";
import type { Hh69NoticeClass, Hh69NoticeTarget } from "@/lib/hh69/notices";
import type { Hh69NoticeRow } from "@/lib/hh69/notices-load";
import { hh69OrderRounds } from "@/lib/hh69/series";
import type { Hh69Booking, Hh69Round } from "@/lib/hh69/types";

/** Names and members as short keys only: the browser needs the counts, not who is who. */
function opaqueTargets(targets: readonly Hh69NoticeTarget[]): Hh69NoticeTarget[] {
  const people = new Map<string, string>();
  const members = new Map<string, string>();
  const key = (map: Map<string, string>, value: string, prefix: string) => {
    if (!map.has(value)) map.set(value, `${prefix}${map.size + 1}`);
    return map.get(value) as string;
  };
  return targets.map((target) => ({
    bookingId: target.bookingId,
    memberId: target.memberId ? key(members, target.memberId, "m") : null,
    person: key(people, target.person, "p"),
    roundId: target.roundId,
  }));
}

/** The people of one notice that staff still have to call, with tap-to-call numbers. */
function CallList({ bookings, notice }: { bookings: Map<string, Hh69Booking>; notice: Hh69NoticeRow }) {
  return (
    <div className="rounded-lg border border-warning/30 bg-warning-bg p-4" data-testid="notice-call-list">
      <p className="font-semibold text-ink">
        ต้องโทรแจ้งเอง <span className="tabular-nums">{notice.not_linked_bookings.length}</span> คน · {notice.subject}
      </p>
      <p className="mt-0.5 text-sm text-ink-muted">คนเหล่านี้ยังไม่ได้จับคู่กับบัญชีสมาชิก จึงไม่เห็นประกาศในแอป</p>
      <ul className="mt-3 grid gap-2">
        {notice.not_linked_bookings.map((id) => {
          const row = bookings.get(id);
          const gone = !row || row.anonymized_at;
          const tel = gone ? null : phoneHref(row.phone);
          return (
            <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2" key={id}>
              <span className="min-w-0 text-sm font-medium text-ink">{gone ? "ลบข้อมูลแล้ว" : hh69ApplicantName(row)}</span>
              {tel && row ? (
                <a className={`${buttonClass("secondary", "md")} tabular-nums`} href={tel}>
                  <Phone aria-hidden="true" className="size-4" />
                  {formatPhone(row.phone)}
                </a>
              ) : (
                <span className="text-sm tabular-nums text-ink-muted">{row && !gone ? formatPhone(row.phone) : "-"}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * ประกาศถึงผู้เรียน on กลุ่มและผู้เรียน: write a notice to the whole project, one group or one class,
 * the call list of the one just sent, and the latest ones sent.
 */
export function Hh69AdminNotices({
  bookings,
  classes,
  cohortId,
  disabled,
  listHref,
  notices,
  ready,
  requestKey,
  rounds,
  sent,
  targets,
}: {
  bookings: Hh69Booking[];
  classes: Hh69NoticeClass[];
  cohortId: string;
  disabled: boolean;
  /** this tab with ?notice=<id>, for "ดูรายชื่อที่ต้องโทร" */
  listHref: (noticeId: string) => string;
  notices: Hh69NoticeRow[];
  /** false before migration 20261223120000: the section says so instead */
  ready: boolean;
  requestKey: string;
  rounds: Hh69Round[];
  /** the notice named by ?notice= (just sent, or opened from the list) */
  sent: Hh69NoticeRow | null;
  targets: Hh69NoticeTarget[];
}) {
  const bookingById = new Map(bookings.map((row) => [row.id, row]));
  const used = new Set(targets.map((target) => target.roundId));
  const groups = hh69OrderRounds(rounds)
    .filter((round) => used.has(round.id))
    .map((round) => ({ id: round.id, label: `${hh69AdminRoundLabel(round)} · ${round.coach}` }));

  return (
    <section aria-labelledby="notices-title" className="scroll-mt-24 rounded-xl border border-line bg-white shadow-card" id="notices">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className={hh69SectionTitle} id="notices-title">
            ประกาศถึงผู้เรียน
          </h2>
          <p className="mt-0.5 text-sm text-ink-muted">ส่งถึงทั้งโครงการ กลุ่มเดียว หรือผู้เรียนในคาบเดียว คนที่จับคู่บัญชีสมาชิกแล้วได้รับในแอป</p>
        </div>
        {ready ? (
          <LessonsAdminDialog
            key={sent?.id ?? "new"}
            title="เขียนประกาศถึงผู้เรียน"
            trigger={
              <>
                <Megaphone aria-hidden="true" className="size-4" />
                เขียนประกาศ
              </>
            }
            triggerClassName={`${buttonClass("primary", "md")} w-full sm:w-fit`}
          >
            <Hh69NoticeForm classes={classes} cohortId={cohortId} disabled={disabled || !targets.length} groups={groups} requestKey={requestKey} targets={opaqueTargets(targets)} />
          </LessonsAdminDialog>
        ) : null}
      </div>
      <div className="grid gap-4 px-5 py-4">
        {!ready ? <p className="text-sm text-ink-muted">ฐานข้อมูลยังไม่พร้อมสำหรับประกาศ (ต้องรัน migration 20261223120000 ก่อน)</p> : null}
        {ready && !targets.length ? <p className="text-sm text-ink-muted">ยังไม่มีผู้เรียนในโครงการนี้</p> : null}
        {sent && sent.not_linked_bookings.length ? <CallList bookings={bookingById} notice={sent} /> : null}
        {notices.length ? (
          <div>
            <h3 className="text-sm font-semibold text-ink">ส่งล่าสุด</h3>
            <ul className="mt-2 divide-y divide-line" data-testid="notice-list">
              {notices.map((notice) => (
                <li className="grid gap-0.5 py-2.5 text-sm" key={notice.id}>
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-semibold text-ink">{notice.subject}</span>
                    <span className="tabular-nums text-ink-muted">{formatThaiDateTime(notice.created_at)}</span>
                  </p>
                  <p className="text-ink-muted">ถึง {notice.audience_label || "ทั้งโครงการ"}</p>
                  <p className="flex flex-wrap items-center gap-x-3 text-ink-muted">
                    <span>
                      ในแอป <span className="font-semibold tabular-nums text-ink">{notice.in_app}</span> คน
                    </span>
                    {notice.not_linked ? (
                      <Link className="inline-flex min-h-11 items-center font-medium text-brand-600 underline-offset-4 hover:underline" href={listHref(notice.id)}>
                        ต้องโทรแจ้งเอง {notice.not_linked} คน ดูรายชื่อ
                      </Link>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : ready ? (
          <p className="text-sm text-ink-muted">ยังไม่เคยส่งประกาศในโครงการนี้</p>
        ) : null}
      </div>
    </section>
  );
}
