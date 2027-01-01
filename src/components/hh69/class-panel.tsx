import { ChevronRight, Phone, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { hh69BookSeat, hh69CancelSeat, hh69CancelSession, hh69GrantMakeup, hh69MarkDay, hh69SetClassCoach } from "@/app/admin/enroll/session-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { LessonsAdminDialog } from "@/components/lessons-admin-dialog";
import { Hh69WaitPeople } from "@/components/hh69/admin-waits";
import { Hh69ClassNoteText } from "@/components/hh69/class-note";
import { Hh69ClassQr } from "@/components/hh69/class-qr";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatPhone, formatThaiDateLong, phoneHref } from "@/lib/display";
import { hh69ApplicantName, hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { type ClassLearner, lessonNumber } from "@/lib/hh69/class-learners";
import type { ClassNote } from "@/lib/hh69/class-notes";
import { type Hh69ApplicantMember, hh69MemberState } from "@/lib/hh69/project-flow";
import { HH69_CHECKIN_MINUTES, hh69CanMarkAttendance, hh69CheckinText, hh69LiveSeats, hh69OffScheduleName } from "@/lib/hh69/session-plan";
import type { Hh69ClassDetail } from "@/lib/hh69/sessions";
import type { WaitQueue } from "@/lib/hh69/waits";
import { mondayOf } from "@/lib/lessons/project-sessions";

const marks = [
  { key: "attended", label: "มา" },
  { key: "late", label: "สาย" },
  { key: "absent", label: "ขาด" },
] as const;

/**
 * A project class opened from the lesson calendar: who is in it, ticking them in, the make-up for an
 * absence, another instructor for this class, adding a learner, cancelling a seat or the whole class,
 * without leaving the calendar. It warns when the instructor said they are away that day, and while
 * check-in is open it shows the class's QR for the learners to scan.
 */
export function Hh69ClassPanel({
  away = null,
  awayCoachIds,
  checkinMinutes = HH69_CHECKIN_MINUTES,
  closeHref,
  coachCode,
  coaches = [],
  disabled,
  item,
  learners,
  members,
  notes,
  nowMs,
  qr = null,
  queue,
  request,
  returnTo,
  takers,
}: {
  /** the class's instructor said they cannot teach that day (lesson_coach_away) */
  away?: { reason: string | null } | null;
  /** instructors away on the class's day: shown but not choosable in "เปลี่ยนผู้สอน" */
  awayCoachIds?: ReadonlySet<string>;
  /** how long before the class check-in opens, as the project says */
  checkinMinutes?: number;
  closeHref: string;
  /** the instructor's code, e.g. PEAGC-TP/GI-01 */
  coachCode?: string;
  /** active instructors of the club, to put another one on this class */
  coaches?: readonly { id: string; label: string }[];
  disabled: boolean;
  item: Hh69ClassDetail;
  /** by seat: which class of the course it is for each of them */
  learners?: ReadonlyMap<string, ClassLearner>;
  /** null: the matching could not be read */
  members: ReadonlyMap<string, Hh69ApplicantMember> | null;
  /** by seat: what the instructor wrote */
  notes?: ReadonlyMap<string, ClassNote>;
  nowMs: number;
  /** the address of the class's check-in QR, only while check-in is open */
  qr?: string | null;
  /** who waits for this class */
  queue?: WaitQueue;
  /** a request for leave or a stand-in to decide, or "needs an instructor" */
  request?: ReactNode;
  returnTo: string;
  /** learners of the project with classes left who are not in this one; undefined: not loaded */
  takers?: readonly { id: string; label: string }[];
}) {
  const seats = hh69LiveSeats(item.seats).sort((a, b) => hh69ApplicantName(a.booking).localeCompare(hh69ApplicantName(b.booking), "th"));
  const day = hh69BangkokDate(item.starts_at) ?? "";
  const cancelled = item.status === "cancelled";
  const canMark = !disabled && !cancelled && hh69CanMarkAttendance(item.starts_at, new Date(nowMs), checkinMinutes);
  const free = Math.max(0, item.capacity - seats.length);
  const others = coaches.filter((coach) => coach.id !== item.coach_id);
  const canChangeCoach = !request && !cancelled && Date.parse(item.ends_at) > nowMs && others.length > 0;
  // Who is in it can change until the class starts.
  const canChangeSeats = !cancelled && Date.parse(item.starts_at) > nowMs;

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-white px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-ink-muted">{formatThaiDateLong(day)}</p>
            <h2 className="text-h2 font-semibold tabular-nums text-ink">
              {hh69BangkokClock(item.starts_at)}–{hh69BangkokClock(item.ends_at)} น.
            </h2>
            <p className="mt-0.5 text-sm text-ink">
              {item.title} · {item.kind === "makeup" ? hh69OffScheduleName(item) : `ครั้งที่ ${item.session_index} ของกลุ่ม`}
            </p>
            <p className="text-sm text-ink-muted">
              {item.coach || "ยังไม่ระบุผู้สอน"}
              {coachCode ? ` (${coachCode})` : ""}
              {item.place ? ` · ${item.place}` : ""}
            </p>
          </div>
          <Link aria-label="ปิดแผง" className="-mr-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-neutral-bg hover:text-ink" href={closeHref} scroll={false}>
            <X aria-hidden="true" className="size-5" />
          </Link>
        </div>
      </header>
      <div className="grid gap-4 px-5 py-5">
        {away && !cancelled && Date.parse(item.ends_at) > nowMs ? (
          <StatusBanner title="ผู้สอนแจ้งว่าไม่ว่างวันนี้" tone="warning">
            {away.reason ? `เหตุผล: ${away.reason} · ` : ""}เลือกผู้สอนคนอื่นสำหรับคาบนี้ หรือยกเลิกคาบ
          </StatusBanner>
        ) : null}
        {request}
        {qr && !disabled ? <Hh69ClassQr title={`${item.title} ${hh69BangkokClock(item.starts_at)}–${hh69BangkokClock(item.ends_at)} น.`} url={qr} /> : null}
        {canChangeCoach ? (
          <details className="rounded-xl border border-line bg-white" open={Boolean(away) || undefined}>
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-brand-600">เปลี่ยนผู้สอนเฉพาะคาบนี้</summary>
            <form action={hh69SetClassCoach} className="flex flex-col gap-2 px-4 pb-4 sm:flex-row">
              <input name="sessionId" type="hidden" value={item.id} />
              <input name="returnTo" type="hidden" value={returnTo} />
              <select aria-label="ผู้สอนแทน" className={`${fieldInputClass("sm")} min-w-0 flex-1`} defaultValue="" name="coachId" required>
                <option disabled value="">
                  เลือกผู้สอน
                </option>
                {others.map((coach) => (
                  <option disabled={awayCoachIds?.has(coach.id)} key={coach.id} value={coach.id}>
                    {coach.label}
                    {awayCoachIds?.has(coach.id) ? " (ไม่ว่างวันนี้)" : ""}
                  </option>
                ))}
              </select>
              <SubmitButton className={buttonClass("secondary", "sm")} disabled={disabled}>
                เปลี่ยน
              </SubmitButton>
            </form>
          </details>
        ) : null}
        {cancelled ? <StatusBadge tone="neutral">ยกเลิกแล้ว{item.cancel_reason ? `: ${item.cancel_reason}` : ""}</StatusBadge> : null}
        <section aria-labelledby="class-learners">
          <h3 className="text-h3 font-semibold text-ink" id="class-learners">
            ผู้เรียน {seats.length}/{item.capacity} คน
          </h3>
          {!cancelled && !canMark && !disabled && seats.length ? <p className="mt-0.5 text-sm text-ink-muted">{hh69CheckinText([checkinMinutes])}</p> : null}
          <ul className="mt-3 grid gap-3">
            {seats.map((seat) => {
              const name = hh69ApplicantName(seat.booking);
              const member = members ? hh69MemberState(members.get(seat.booking_id)) : null;
              const tel = phoneHref(seat.booking.phone);
              return (
                <li className="rounded-xl border border-line bg-white p-4" key={seat.id}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-base font-semibold text-ink">
                      {name} <span className="tabular-nums">{lessonNumber(learners?.get(seat.id))}</span>
                    </p>
                    {member?.memberId ? (
                      <Link className="underline-offset-4 hover:underline" href={`/admin/members/${member.memberId}`}>
                        <StatusBadge tone={member.tone}>{member.label}</StatusBadge>
                      </Link>
                    ) : member ? (
                      <StatusBadge tone={member.tone}>{member.label}</StatusBadge>
                    ) : null}
                  </div>
                  {tel ? (
                    <a className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium tabular-nums text-brand-600 underline-offset-4 hover:underline" href={tel}>
                      <Phone aria-hidden="true" className="size-4" />
                      {formatPhone(seat.booking.phone)}
                    </a>
                  ) : null}
                  {canMark || (!cancelled && seat.status !== "booked") ? (
                    <div className="mt-1 grid grid-cols-3 gap-2">
                      {marks.map((mark) => (
                        <form action={hh69MarkDay} key={mark.key}>
                          <input name="seatId" type="hidden" value={seat.id} />
                          <input name="mark" type="hidden" value={mark.key} />
                          <input name="returnTo" type="hidden" value={returnTo} />
                          <SubmitButton
                            aria-label={`${mark.label}: ${name}`}
                            aria-pressed={seat.status === mark.key}
                            className={`${buttonClass(seat.status === mark.key ? "primary" : "secondary", "md")} w-full`}
                            disabled={!canMark}
                            pendingText="…"
                          >
                            {mark.label}
                          </SubmitButton>
                        </form>
                      ))}
                    </div>
                  ) : null}
                  {seat.status === "absent" && !item.is_extra ? (
                    <form action={hh69GrantMakeup} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <input name="cohortId" type="hidden" value={item.cohort_id} />
                      <input name="seatId" type="hidden" value={seat.id} />
                      <input name="give" type="hidden" value={seat.makeup_granted_at ? "0" : "1"} />
                      <input name="returnTo" type="hidden" value={returnTo} />
                      <span className="text-sm text-ink-muted">{seat.makeup_granted_at ? "ได้สิทธิ์ชดเชยแล้ว" : "คืนสิทธิ์ให้เรียนคาบอื่นแทน"}</span>
                      <SubmitButton className={buttonClass(seat.makeup_granted_at ? "ghost" : "secondary", "sm")} disabled={disabled}>
                        {seat.makeup_granted_at ? "ถอนสิทธิ์ชดเชย" : "ให้สิทธิ์ชดเชย"}
                      </SubmitButton>
                    </form>
                  ) : null}
                  {canChangeSeats && seat.status === "booked" ? (
                    <form action={hh69CancelSeat} className="mt-1">
                      <input name="cohortId" type="hidden" value={item.cohort_id} />
                      <input name="seatId" type="hidden" value={seat.id} />
                      <input name="returnTo" type="hidden" value={returnTo} />
                      <ConfirmSubmitButton
                        aria-label={`ยกเลิกที่นั่ง: ${name}`}
                        className={buttonClass("ghost", "sm")}
                        confirmLabel="ยกเลิกที่นั่ง"
                        disabled={disabled}
                        message={`ยกเลิกที่นั่งของ ${name} ในคาบนี้ ผู้เรียนจะได้สิทธิ์คืน 1 คาบ และที่นั่งจะว่างให้คนอื่นในโครงการ`}
                        title="ยกเลิกที่นั่ง"
                      >
                        ยกเลิกที่นั่ง
                      </ConfirmSubmitButton>
                    </form>
                  ) : null}
                  <Hh69ClassNoteText note={notes?.get(seat.id)} />
                </li>
              );
            })}
            {free && !cancelled ? (
              <li className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-muted">
                ว่าง {free} ที่
                {canChangeSeats && takers ? (
                  <form action={hh69BookSeat} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <input name="cohortId" type="hidden" value={item.cohort_id} />
                    <input name="sessionId" type="hidden" value={item.id} />
                    <input name="returnTo" type="hidden" value={returnTo} />
                    <label className="block min-w-0 flex-1">
                      <span className={fieldLabel}>เพิ่มผู้เรียนที่ยังมีคาบเหลือ</span>
                      <select className={fieldInputClass("md")} defaultValue="" disabled={disabled || takers.length === 0} name="bookingId" required>
                        <option disabled value="">
                          {takers.length ? "เลือกผู้เรียน" : "ไม่มีผู้เรียนที่ยังมีคาบเหลือ"}
                        </option>
                        {takers.map((taker) => (
                          <option key={taker.id} value={taker.id}>
                            {taker.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <SubmitButton className={buttonClass("secondary", "md")} disabled={disabled || takers.length === 0} pendingText="กำลังเพิ่ม...">
                      เพิ่ม
                    </SubmitButton>
                  </form>
                ) : null}
              </li>
            ) : null}
          </ul>
        </section>
        {queue ? (
          <section aria-labelledby="class-queue">
            <h3 className="text-h3 font-semibold text-ink" id="class-queue">
              คิวรอ {queue.people.length} คน
            </h3>
            <Hh69WaitPeople disabled={disabled} queue={queue} returnTo={returnTo} />
          </section>
        ) : null}
        {canChangeSeats ? (
          <LessonsAdminDialog title="ยกเลิกคาบนี้" trigger="ยกเลิกคาบนี้" triggerClassName={buttonClass("danger", "md")}>
            <form action={hh69CancelSession} className="grid gap-4">
              <input name="cohortId" type="hidden" value={item.cohort_id} />
              <input name="sessionId" type="hidden" value={item.id} />
              <input name="returnTo" type="hidden" value={returnTo} />
              <p className="text-ink-muted">ผู้เรียน {seats.length} คนในคาบนี้ได้สิทธิ์คืนคนละ 1 คาบ ผู้เรียนที่เป็นสมาชิกและผู้สอนได้รับแจ้งในแอป</p>
              <label className="block">
                <span className={fieldLabel}>เหตุผล (ไม่บังคับ)</span>
                <input className={fieldInputClass("md")} disabled={disabled} maxLength={300} name="reason" placeholder="เช่น ฝนตก" />
              </label>
              <SubmitButton className={buttonClass("danger")} disabled={disabled} pendingText="กำลังยกเลิก...">
                ยืนยันยกเลิกคาบ
              </SubmitButton>
            </form>
          </LessonsAdminDialog>
        ) : null}
        <Link
          className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-brand-600 hover:underline"
          href={`/admin/enroll/${item.cohort_id}?tab=sessions&week=${mondayOf(day)}#session-${item.id}`}
        >
          ดูคาบนี้ในหน้าโครงการ
          <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
      </div>
    </>
  );
}
