import { ChevronDown, Phone, UserRoundX, X } from "lucide-react";
import Link from "next/link";

import { hh69CoachMarkAttendance } from "@/app/coach/actions";
import { Hh69ClassNoteForm, Hh69ClassNoteText } from "@/components/hh69/class-note";
import { Hh69ClassQr } from "@/components/hh69/class-qr";
import { CoachRequestForm, CoachRequestItem } from "@/components/lessons-coach-requests";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatPhone, formatThaiDateLong, phoneHref } from "@/lib/display";
import { hh69ApplicantName, hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { lessonNumber } from "@/lib/hh69/class-learners";
import type { ClassNote } from "@/lib/hh69/class-notes";
import type { CoachClass } from "@/lib/hh69/coach-calendar";
import { hh69CanMarkAttendance, hh69CheckinText, hh69OffScheduleName, hh69SeatLabels } from "@/lib/hh69/session-plan";
import type { CoachRequestRow } from "@/lib/lessons/coach-requests";

const marks = ["attended", "late", "absent"] as const;

/**
 * A class opened from the instructor's calendar: who is in it, how to reach them, and มา / สาย / ขาด
 * once check-in is open, a note for each of them, and before the class the request for leave or a
 * stand-in. Who is in the class cannot be changed here. While check-in is open the instructor can
 * show a QR the learners scan to tick themselves in.
 */
export function Hh69CoachClassPanel({
  ask,
  checkinMinutes,
  closeHref,
  disabled,
  item,
  notes,
  nowMs,
  qr = null,
  returnTo,
}: {
  /** null: someone else's schedule, or requests are not available */
  ask: { coaches: { full_name: string; id: string; nickname: string | null }[]; names: ReadonlyMap<string, string>; pending: CoachRequestRow | undefined } | null;
  checkinMinutes: number;
  closeHref: string;
  disabled: boolean;
  item: CoachClass;
  notes: ReadonlyMap<string, ClassNote>;
  nowMs: number;
  /** the address of the class's check-in QR, only while check-in is open */
  qr?: string | null;
  returnTo: string;
}) {
  const ahead = Date.parse(item.starts_at) > nowMs;
  const canMark = !disabled && hh69CanMarkAttendance(item.starts_at, new Date(nowMs), checkinMinutes);
  const free = Math.max(0, item.capacity - item.learners.length);
  return (
    <>
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-white px-5 py-4">
        <div className="min-w-0">
          <p className="text-sm text-ink-muted">{formatThaiDateLong(hh69BangkokDate(item.starts_at))}</p>
          <h2 className="text-h2 font-semibold tabular-nums text-ink">
            {hh69BangkokClock(item.starts_at)}–{hh69BangkokClock(item.ends_at)} น.
          </h2>
          <p className="mt-0.5 text-sm text-ink">
            {item.cohort_title} · {item.kind === "makeup" ? hh69OffScheduleName(item) : `ครั้งที่ ${item.session_index} ของกลุ่ม`}
          </p>
          {item.location ? <p className="text-sm text-ink-muted">{item.location}</p> : null}
        </div>
        <Link aria-label="ปิดแผง" className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-neutral-bg hover:text-ink" href={closeHref} scroll={false}>
          <X aria-hidden="true" className="size-5" />
        </Link>
      </header>
      {qr && !disabled ? (
        <div className="px-5 pt-5">
          <Hh69ClassQr title={`${item.cohort_title} ${hh69BangkokClock(item.starts_at)}–${hh69BangkokClock(item.ends_at)} น.`} url={qr} />
        </div>
      ) : null}
      <section aria-labelledby="class-learners" className="px-5 py-5">
        <h3 className="text-h3 font-semibold text-ink" id="class-learners">
          ผู้เรียน {item.learners.length}/{item.capacity} คน
        </h3>
        {!canMark && item.learners.length ? <p className="mt-0.5 text-sm text-ink-muted">{hh69CheckinText([checkinMinutes])}</p> : null}
        <ul className="mt-3 grid gap-3">
          {item.learners.map((learner) => {
            const name = hh69ApplicantName(learner);
            const tel = phoneHref(learner.phone);
            return (
              <li className="rounded-xl border border-line bg-white p-4" key={learner.seat_id}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="text-base font-semibold text-ink">
                    {name} <span className="tabular-nums">{lessonNumber(learner)}</span>
                  </p>
                  {learner.is_member === null ? null : <StatusBadge tone={learner.is_member ? "success" : "neutral"}>{learner.is_member ? "สมาชิก" : "ยังไม่เป็นสมาชิก"}</StatusBadge>}
                </div>
                {learner.remaining ? <p className="mt-0.5 text-sm text-ink-muted">ยังไม่ได้ลงคาบ {learner.remaining} ครั้ง</p> : null}
                {tel ? (
                  <a className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium tabular-nums text-brand-600 underline-offset-4 hover:underline" href={tel}>
                    <Phone aria-hidden="true" className="size-4" />
                    โทร {formatPhone(learner.phone)}
                  </a>
                ) : null}
                {canMark ? (
                  <div className="mt-1 grid grid-cols-3 gap-2">
                    {marks.map((mark) => (
                      <form action={hh69CoachMarkAttendance} key={mark}>
                        <input name="seatId" type="hidden" value={learner.seat_id} />
                        <input name="mark" type="hidden" value={mark} />
                        <input name="returnTo" type="hidden" value={returnTo} />
                        <SubmitButton
                          aria-label={`${hh69SeatLabels[mark]}: ${name}`}
                          aria-pressed={learner.seat_status === mark}
                          className={`${buttonClass(learner.seat_status === mark ? "primary" : "secondary", "md")} w-full`}
                          pendingText="…"
                        >
                          {hh69SeatLabels[mark]}
                        </SubmitButton>
                      </form>
                    ))}
                  </div>
                ) : learner.seat_status !== "booked" ? (
                  <p className="mt-1 text-sm font-medium text-ink">{hh69SeatLabels[learner.seat_status]}</p>
                ) : null}
                <Hh69ClassNoteText note={notes.get(learner.seat_id)} />
                {canMark ? <Hh69ClassNoteForm disabled={disabled} learner={name} note={notes.get(learner.seat_id)} returnTo={returnTo} seatId={learner.seat_id} /> : null}
              </li>
            );
          })}
          {free ? <li className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-muted">ว่าง {free} ที่</li> : null}
        </ul>
      </section>
      {ask && ahead ? (
        <section aria-label="ขอลา / ให้คนอื่นสอนแทน" className="px-5 pb-6" id="class-request">
          {ask.pending ? (
            <div className="rounded-xl border border-warning/30 bg-warning-bg p-4">
              <CoachRequestItem demo={disabled} from="class" names={ask.names} returnTo={returnTo} row={ask.pending} showSlot={false} />
            </div>
          ) : (
            <details className="group/ask rounded-xl border border-line bg-white">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-base font-semibold text-brand-600 [&::-webkit-details-marker]:hidden">
                <UserRoundX aria-hidden="true" className="size-5" />
                สอนคาบนี้ไม่ได้ ขอลา / ให้คนอื่นสอนแทน
                <ChevronDown aria-hidden="true" className="ml-auto size-5 shrink-0 transition group-open/ask:rotate-180" />
              </summary>
              <div className="px-4 pb-4 pt-1">
                <CoachRequestForm coaches={ask.coaches} demo={disabled} projectClass={{ returnTo }} slotId={item.session_id} />
              </div>
            </details>
          )}
        </section>
      ) : null}
    </>
  );
}
