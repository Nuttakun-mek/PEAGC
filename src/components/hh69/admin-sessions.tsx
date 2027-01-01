import Link from "next/link";
import { ChevronLeft, ChevronRight, RefreshCw, UserPlus, Users } from "lucide-react";

import {
  hh69BookSeat,
  hh69CancelSeat,
  hh69CancelSession,
  hh69GenerateSessions,
  hh69GrantMakeup,
  hh69MarkAttendance,
  hh69SetProjectCoach,
  hh69SetRoundCoach,
} from "@/app/admin/enroll/session-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Hh69MakeupButton } from "@/components/hh69/admin-makeup";
import { LessonsAdminDialog } from "@/components/lessons-admin-dialog";
import { StatusBanner } from "@/components/status-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, card, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69ApplicantName, hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { type Hh69ApplicantMember, hh69MemberState } from "@/lib/hh69/project-flow";
import { hh69RoundDaysName } from "@/lib/hh69/series";
import {
  hh69CanMarkAttendance,
  hh69LiveSeats,
  hh69OffScheduleName,
  hh69SeatLabels,
  hh69SessionResults,
  hh69SessionState,
} from "@/lib/hh69/session-plan";
import type { Hh69Coach, Hh69CreditRow, Hh69SessionRow } from "@/lib/hh69/sessions";
import type { Hh69Booking, Hh69Round } from "@/lib/hh69/types";
import { addDays } from "@/lib/lessons/booking";

const sessionMessages: Record<string, string> = {
  ...hh69SessionResults,
  "coach-away": "ยังไม่ได้เปลี่ยน ผู้สอนคนนี้แจ้งว่าไม่ว่างในวันที่กลุ่มมีคาบ เลือกคนอื่น หรือเปลี่ยนผู้สอนเฉพาะคาบนั้นในปฏิทิน",
  "coach-set": "บันทึกผู้สอนประจำกลุ่มแล้ว คาบที่ยังไม่ถึงเปลี่ยนตามด้วย",
  "makeup-created": "เปิดคาบสำรองแล้ว",
  "makeup-invalid": "กรุณาระบุวัน เวลาเริ่ม เวลาจบ และจำนวนที่นั่ง (1-20) ให้ถูกต้อง",
  "pick-learner": "กรุณาเลือกผู้เรียน",
  "session-cancelled": "ยกเลิกคาบแล้ว ผู้เรียนได้สิทธิ์คืน คนที่เป็นสมาชิกได้รับแจ้งในแอป คนที่ยังไม่สมัครต้องโทรบอก",
  "sessions-failed": "ทำรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
};
const successResults = new Set(["booked", "cancelled", "coach-set", "makeup-created", "makeup-granted", "makeup-withdrawn", "marked", "session-cancelled", "sessions-generated"]);

const seatTone: Record<string, string> = {
  absent: "bg-danger-bg text-danger",
  attended: "bg-success-bg text-success",
  booked: "bg-neutral-bg text-ink-muted",
  cancelled: "bg-neutral-bg text-ink-subtle line-through",
  late: "bg-warning-bg text-warning",
};

function learnerName(booking: Hh69Booking | undefined) {
  if (!booking) return "ผู้เรียน";
  return hh69ApplicantName(booking);
}

function roundLabel(round: Hh69Round | undefined) {
  if (!round) return "คาบสำรอง";
  return `กลุ่ม${hh69RoundDaysName(round)} ${hh69BangkokClock(round.starts_at)}`;
}

/**
 * ตารางเรียน: sessions of one week with attendance, open seats and make-up sessions. Every button
 * posts to session-actions.ts, which calls the hh69.* functions (they check the caller).
 */
export function Hh69AdminSessions({
  bookings,
  checkinMinutes,
  coaches,
  coachesFailed,
  cohortId,
  credits,
  disabled,
  members,
  query,
  rounds,
  sessionCount,
  sessions,
  week,
}: {
  bookings: Hh69Booking[];
  /** how long before a class check-in opens in this project (undefined: the usual time) */
  checkinMinutes?: number;
  coaches: Hh69Coach[];
  /** the groups or the instructors could not be read */
  coachesFailed: boolean;
  cohortId: string;
  credits: Map<string, Hh69CreditRow>;
  disabled: boolean;
  /** null: the matching could not be read */
  members: Map<string, Hh69ApplicantMember> | null;
  query: { made?: string; moved?: string; released?: string; seated?: string; status?: string };
  rounds: Hh69Round[];
  sessionCount: number;
  sessions: Hh69SessionRow[];
  week: string;
}) {
  const now = new Date();
  const today = hh69BangkokDate(now.toISOString()) ?? "";
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  // A group's form saves the instructor it shows, and would show "ไม่ระบุ" for one it could not read: no form then.
  const coachRounds = coachesFailed ? [] : rounds;
  const bookingById = new Map(bookings.map((booking) => [booking.id, booking]));
  const result = query.status?.startsWith("s-") ? query.status.slice(2) : null;
  const message =
    result === "sessions-generated"
      ? `สร้างตารางแล้ว: คาบใหม่ ${query.made ?? 0} คาบ · ลงชื่อผู้เรียน ${query.seated ?? 0} ที่นั่ง${Number(query.moved ?? 0) > 0 ? ` · ปรับคาบที่ยังไม่ถึง ${query.moved} คาบ` : ""}${Number(query.released ?? 0) > 0 ? ` · คืนที่นั่งของผู้ที่ยกเลิกการสมัคร ${query.released} ที่นั่ง` : ""}`
      : result
        ? sessionMessages[result]
        : null;

  // Learners who can still be put in a session: active, with credit left.
  const withCredit = bookings
    .filter((booking) => !booking.cancelled_at && !booking.anonymized_at && (credits.get(booking.id)?.remaining ?? 0) > 0)
    .sort((a, b) => learnerName(a).localeCompare(learnerName(b), "th"));

  const days = new Map<string, Hh69SessionRow[]>();
  for (const session of sessions) {
    const day = hh69BangkokDate(session.starts_at) ?? session.starts_at.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), session]);
  }

  const weekHref = (monday: string) => `?tab=sessions&week=${monday}#sessions`;
  const weekEnd = addDays(week, 6);
  // Only days with a class get a box; the rest are counted in one line.
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const busyDays = weekDays.filter((day) => days.has(day));
  const emptyDays = weekDays.filter((day) => !days.has(day));
  // The make-up form starts on the first day of this week that is not over, else today.
  const makeupDay = weekDays.find((day) => day >= today) ?? today;
  const previousWeek = addDays(week, -7);
  const nextWeek = addDays(week, 7);

  return (
    <section className="mt-6 grid scroll-mt-24 gap-4" id="sessions">
      {message ? (
        <StatusBanner floating tone={successResults.has(result ?? "") ? "success" : "error"}>
          {message}
        </StatusBanner>
      ) : null}

      <div className={`${card} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
        <div>
          <h2 className="text-h3 font-semibold text-ink">คาบเรียน</h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {sessionCount
              ? `มีคาบในระบบ ${sessionCount} คาบ ระบบปรับให้เองเมื่อมีคนสมัคร ยกเลิก หรือแก้กลุ่มเรียน (คาบที่เริ่มหรือเช็กชื่อแล้วไม่ถูกแก้ไข)`
              : "ยังไม่ได้สร้างตาราง กดสร้างเพื่อแตกกลุ่มเรียนเป็นคาบตามวันที่ และลงชื่อผู้เรียนทุกคนในคาบของกลุ่มตนเอง กดครั้งเดียว หลังจากนั้นระบบปรับให้เอง"}
          </p>
        </div>
        <form action={hh69GenerateSessions}>
          <input name="cohortId" type="hidden" value={cohortId} />
          <SubmitButton className={buttonClass(sessionCount ? "secondary" : "primary", "md")} disabled={disabled} pendingText="กำลังจัดตารางเรียน...">
            <RefreshCw className="size-4" aria-hidden="true" />
            {sessionCount ? "อัปเดตตารางเรียน" : "สร้างตารางเรียน"}
          </SubmitButton>
        </form>
      </div>

      <nav aria-label="เลือกสัปดาห์" className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1">
        <Link className={`${buttonClass("ghost", "md")} min-h-11 px-2`} href={weekHref(previousWeek)}>
          <ChevronLeft className="size-4" aria-hidden="true" /> สัปดาห์ก่อน
        </Link>
        <p className="text-center text-sm font-semibold text-ink">
          {formatThaiDateShort(week)} – {formatThaiDateShort(weekEnd)}
        </p>
        <Link className={`${buttonClass("ghost", "md")} min-h-11 px-2`} href={weekHref(nextWeek)}>
          สัปดาห์ถัดไป <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-ink-muted">
          {busyDays.length ? `มีคาบ ${busyDays.length} วัน` : "สัปดาห์นี้ไม่มีคาบ ลองดูสัปดาห์ก่อนหรือถัดไป"}
          {busyDays.length && emptyDays.length ? ` · ไม่มีคาบ ${emptyDays.length} วัน` : ""}
        </p>
        {disabled ? null : <Hh69MakeupButton coaches={coaches} cohortId={cohortId} day={makeupDay} today={today} version={now.getTime()} />}
      </div>

      <div className="grid gap-3">
        {busyDays.map((day) => {
          const list = days.get(day) ?? [];
          return (
          <section aria-label={formatThaiDateShort(day)} className="rounded-xl border border-line bg-white px-4 py-2 shadow-card" key={day}>
            <h3 className={`flex min-h-10 items-center text-sm font-semibold ${day === today ? "text-brand-600" : "text-ink"}`}>
              {formatThaiDateShort(day)}
              {day === today ? " (วันนี้)" : ""}
              <span className="ml-2 font-normal text-ink-subtle">{list.length} คาบ</span>
            </h3>
            <ul className="mb-2 mt-1 grid gap-3">
              {list.map((session) => {
                const live = hh69LiveSeats(session.seats);
                const state = hh69SessionState(session, live.length);
                const started = new Date(session.starts_at) <= now;
                const canMark = session.status === "scheduled" && hh69CanMarkAttendance(session.starts_at, now, checkinMinutes);
                const takers = withCredit.filter((booking) => !live.some((seat) => seat.booking_id === booking.id));
                return (
                  <li className="rounded-lg border border-line p-3" id={`session-${session.id}`} key={session.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm">
                        <span className="font-semibold tabular-nums text-ink">
                          {hh69BangkokClock(session.starts_at)}–{hh69BangkokClock(session.ends_at)}
                        </span>{" "}
                        <span className="text-ink-muted">
                          · {session.kind === "makeup" ? hh69OffScheduleName(session) : `${roundLabel(roundById.get(session.round_id ?? ""))} ครั้งที่ ${session.session_index}`}
                          {session.coach_name ? ` · ${session.coach_name}` : ""}
                          {session.location ? ` · ${session.location}` : ""}
                        </span>
                      </p>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          state === "cancelled" ? "bg-neutral-bg text-ink-subtle" : state === "short" ? "bg-warning-bg text-warning" : "bg-success-bg text-success"
                        }`}
                      >
                        {state === "cancelled"
                          ? `ยกเลิกแล้ว${session.cancel_reason ? `: ${session.cancel_reason}` : ""}`
                          : `${live.length}/${session.capacity} คน${state === "short" ? ` · ต้องมีอย่างน้อย ${session.min_to_run} คน` : ""}`}
                      </span>
                    </div>

                    <ul className="mt-2 grid gap-2">
                      {session.seats
                        .filter((seat) => seat.status !== "cancelled" || session.status === "cancelled")
                        .map((seat) => (
                          <li className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-canvas px-3 py-2 text-sm" key={seat.id}>
                            <span className="min-w-0">
                              <span className="font-medium text-ink">{learnerName(bookingById.get(seat.booking_id))}</span>{" "}
                              <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${seatTone[seat.status]}`}>{hh69SeatLabels[seat.status]}</span>
                              {members ? (
                                <StatusBadge tone={hh69MemberState(members.get(seat.booking_id)).tone}>{hh69MemberState(members.get(seat.booking_id)).label}</StatusBadge>
                              ) : null}
                              {seat.source === "refill" ? <span className="ml-1 text-xs text-ink-subtle">(เข้าแทน)</span> : null}
                              {seat.makeup_granted_at ? <span className="ml-1 text-xs font-medium text-success">ได้สิทธิ์ชดเชยแล้ว</span> : null}
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5">
                              {canMark && seat.status !== "cancelled"
                                ? (["attended", "late", "absent"] as const).map((mark) => (
                                    <form action={hh69MarkAttendance} key={mark}>
                                      <input name="cohortId" type="hidden" value={cohortId} />
                                      <input name="seatId" type="hidden" value={seat.id} />
                                      <input name="mark" type="hidden" value={mark} />
                                      <input name="week" type="hidden" value={week} />
                                      <SubmitButton
                                        aria-pressed={seat.status === mark}
                                        className={`${buttonClass(seat.status === mark ? "primary" : "secondary", "sm")} min-w-12`}
                                        disabled={disabled}
                                        pendingText="…"
                                      >
                                        {hh69SeatLabels[mark]}
                                      </SubmitButton>
                                    </form>
                                  ))
                                : null}
                              {seat.status === "absent" && !session.is_extra ? (
                                <form action={hh69GrantMakeup}>
                                  <input name="cohortId" type="hidden" value={cohortId} />
                                  <input name="seatId" type="hidden" value={seat.id} />
                                  <input name="give" type="hidden" value={seat.makeup_granted_at ? "0" : "1"} />
                                  <input name="week" type="hidden" value={week} />
                                  <SubmitButton className={buttonClass(seat.makeup_granted_at ? "ghost" : "secondary", "sm")} disabled={disabled} pendingText="กำลังบันทึก...">
                                    {seat.makeup_granted_at ? "ถอนสิทธิ์ชดเชย" : "ให้สิทธิ์ชดเชย"}
                                  </SubmitButton>
                                </form>
                              ) : null}
                              {!started && seat.status === "booked" && session.status === "scheduled" ? (
                                <form action={hh69CancelSeat}>
                                  <input name="cohortId" type="hidden" value={cohortId} />
                                  <input name="seatId" type="hidden" value={seat.id} />
                                  <input name="week" type="hidden" value={week} />
                                  <ConfirmSubmitButton
                                    className={buttonClass("ghost", "sm")}
                                    confirmLabel="ยกเลิกที่นั่ง"
                                    disabled={disabled}
                                    message={`ยกเลิกที่นั่งของ ${learnerName(bookingById.get(seat.booking_id))} ในคาบนี้ ผู้เรียนจะได้สิทธิ์คืน 1 คาบ และที่นั่งจะว่างให้ผู้เรียนคนอื่นในโครงการ`}
                                    title="ยกเลิกที่นั่ง"
                                  >
                                    ยกเลิกที่นั่ง
                                  </ConfirmSubmitButton>
                                </form>
                              ) : null}
                            </span>
                          </li>
                        ))}
                    </ul>

                    {session.status === "scheduled" && !started ? (
                      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
                        {live.length < session.capacity ? (
                          <form action={hh69BookSeat} className="flex flex-wrap items-end gap-2">
                            <input name="cohortId" type="hidden" value={cohortId} />
                            <input name="sessionId" type="hidden" value={session.id} />
                            <input name="week" type="hidden" value={week} />
                            <label className="block">
                              <span className={fieldLabel}>เพิ่มผู้เรียนที่มีสิทธิ์คงเหลือ</span>
                              <select className={fieldInputClass("sm")} defaultValue="" disabled={disabled || takers.length === 0} name="bookingId">
                                <option value="">{takers.length ? "เลือกผู้เรียน" : "ไม่มีผู้เรียนที่มีสิทธิ์คงเหลือ"}</option>
                                {takers.map((booking) => (
                                  <option key={booking.id} value={booking.id}>
                                    {learnerName(booking)} · เหลือ {credits.get(booking.id)?.remaining ?? 0} คาบ
                                  </option>
                                ))}
                              </select>
                            </label>
                            <SubmitButton className={buttonClass("secondary", "sm")} disabled={disabled || takers.length === 0} pendingText="กำลังเพิ่ม...">
                              <UserPlus className="size-4" aria-hidden="true" /> เพิ่ม
                            </SubmitButton>
                          </form>
                        ) : (
                          <span />
                        )}
                        <LessonsAdminDialog title="ยกเลิกคาบเรียน" trigger="ยกเลิกคาบ" triggerClassName={buttonClass("ghost", "sm")}>
                          <form action={hh69CancelSession} className="grid gap-4">
                            <input name="cohortId" type="hidden" value={cohortId} />
                            <input name="sessionId" type="hidden" value={session.id} />
                            <input name="week" type="hidden" value={week} />
                            <p className="text-ink-muted">ยกเลิกคาบนี้ทั้งคาบ ผู้เรียนทุกคนในคาบจะได้สิทธิ์คืน 1 คาบ</p>
                            <label className="block">
                              <span className={fieldLabel}>เหตุผล (ไม่บังคับ)</span>
                              <input className={fieldInputClass("md")} disabled={disabled} maxLength={300} name="reason" placeholder="เช่น ฝนตก" />
                            </label>
                            <SubmitButton className={buttonClass("danger")} disabled={disabled} pendingText="กำลังยกเลิก...">
                              ยืนยันยกเลิกคาบ
                            </SubmitButton>
                          </form>
                        </LessonsAdminDialog>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
          );
        })}
      </div>

      <details className={card}>
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <Users className="size-5 text-brand-600" aria-hidden="true" /> ผู้สอนประจำกลุ่ม
        </summary>
        <p className="mt-1 text-sm text-ink-muted">ผู้สอนที่เลือกจะเห็นคาบของกลุ่มในหน้าผู้สอน และเช็คชื่อผู้เรียนได้ ผู้สอนมาจากรายชื่อสมาชิกประเภท &quot;ผู้สอน&quot;</p>
        {coachesFailed ? (
          <StatusBanner className="mt-3" tone="warning">
            โหลดข้อมูลไม่ครบ จึงยังเปลี่ยนผู้สอนประจำกลุ่มไม่ได้ ผู้สอนที่ตั้งไว้ยังอยู่เหมือนเดิม กรุณาโหลดหน้านี้ใหม่
          </StatusBanner>
        ) : null}
        {coachRounds.length > 1 && coaches.length ? (
          <form action={hh69SetProjectCoach} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3 text-sm">
            <input name="cohortId" type="hidden" value={cohortId} />
            <span className="min-w-48 font-semibold text-ink">ทุกกลุ่ม ({coachRounds.length})</span>
            <select
              aria-label="ผู้สอนของทุกกลุ่ม"
              className={`${fieldInputClass("sm", { margin: false })} w-auto min-w-40`}
              defaultValue={coaches.length === 1 ? coaches[0].id : ""}
              disabled={disabled}
              name="coachId"
              required
            >
              <option disabled value="">
                เลือกผู้สอน
              </option>
              {coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.nickname || coach.full_name}
                </option>
              ))}
            </select>
            <SubmitButton className={buttonClass("primary", "sm")} disabled={disabled}>
              ใช้กับทุกกลุ่ม
            </SubmitButton>
          </form>
        ) : null}
        <ul className="mt-3 grid gap-2">
          {coachRounds.map((round) => (
            <li key={round.id}>
              <form action={hh69SetRoundCoach} className="flex flex-wrap items-center gap-2 text-sm">
                <input name="cohortId" type="hidden" value={cohortId} />
                <input name="roundId" type="hidden" value={round.id} />
                <span className="min-w-48 font-medium text-ink">
                  {roundLabel(round)} · เริ่ม {formatThaiDateShort(round.starts_at)}
                </span>
                <select
                  aria-label={`ผู้สอนของ${roundLabel(round)}`}
                  className={`${fieldInputClass("sm", { margin: false })} w-auto min-w-40`}
                  defaultValue={round.coach_id ?? ""}
                  disabled={disabled}
                  name="coachId"
                >
                  <option value="">ไม่ระบุ ({round.coach || "-"})</option>
                  {coaches.map((coach) => (
                    <option key={coach.id} value={coach.id}>
                      {coach.nickname || coach.full_name}
                    </option>
                  ))}
                </select>
                <SubmitButton className={buttonClass("secondary", "sm")} disabled={disabled}>
                  บันทึก
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
