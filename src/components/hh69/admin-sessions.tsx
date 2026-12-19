import Link from "next/link";
import { CalendarPlus, ChevronLeft, ChevronRight, RefreshCw, UserPlus, Users } from "lucide-react";

import {
  hh69BookSeat,
  hh69CancelSeat,
  hh69CancelSession,
  hh69CreateMakeupSession,
  hh69GenerateSessions,
  hh69MarkAttendance,
  hh69SetRoundCoach,
} from "@/app/admin/enroll/session-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, card, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69AddDays, hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { hh69RoundDaysName } from "@/lib/hh69/series";
import {
  hh69CanMarkAttendance,
  hh69LiveSeats,
  hh69SeatLabels,
  hh69SessionResults,
  hh69SessionState,
} from "@/lib/hh69/session-plan";
import type { Hh69Coach, Hh69CreditRow, Hh69SessionRow } from "@/lib/hh69/sessions";
import type { Hh69Booking, Hh69Round } from "@/lib/hh69/types";

const sessionMessages: Record<string, string> = {
  ...hh69SessionResults,
  "coach-set": "บันทึกผู้สอนประจำกลุ่มแล้ว คาบที่ยังไม่ถึงเปลี่ยนตามด้วย",
  "makeup-created": "เปิดคาบสำรองแล้ว",
  "makeup-invalid": "กรุณาระบุวัน เวลาเริ่ม เวลาจบ และจำนวนที่นั่ง (1-20) ให้ถูกต้อง",
  "pick-learner": "กรุณาเลือกผู้เรียน",
  "session-cancelled": "ยกเลิกคาบแล้ว ผู้เรียนในคาบได้สิทธิ์คืน",
  "sessions-failed": "ทำรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
};
const successResults = new Set(["booked", "cancelled", "coach-set", "makeup-created", "marked", "session-cancelled", "sessions-generated"]);

const seatTone: Record<string, string> = {
  absent: "bg-danger-bg text-danger",
  attended: "bg-success-bg text-success",
  booked: "bg-neutral-bg text-ink-muted",
  cancelled: "bg-neutral-bg text-ink-subtle line-through",
  late: "bg-warning-bg text-warning",
};

function learnerName(booking: Hh69Booking | undefined) {
  if (!booking) return "ผู้เรียน";
  return `${booking.first_name} ${booking.last_name}${booking.nickname ? ` (${booking.nickname})` : ""}`;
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
  coaches,
  cohortId,
  credits,
  disabled,
  query,
  rounds,
  sessionCount,
  sessions,
  week,
}: {
  bookings: Hh69Booking[];
  coaches: Hh69Coach[];
  cohortId: string;
  credits: Map<string, Hh69CreditRow>;
  disabled: boolean;
  query: { made?: string; released?: string; seated?: string; status?: string };
  rounds: Hh69Round[];
  sessionCount: number;
  sessions: Hh69SessionRow[];
  week: string;
}) {
  const now = new Date();
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const bookingById = new Map(bookings.map((booking) => [booking.id, booking]));
  const result = query.status?.startsWith("s-") ? query.status.slice(2) : null;
  const message =
    result === "sessions-generated"
      ? `สร้างตารางแล้ว: คาบใหม่ ${query.made ?? 0} คาบ · ลงชื่อผู้เรียน ${query.seated ?? 0} ที่นั่ง${Number(query.released ?? 0) > 0 ? ` · คืนที่นั่งของผู้ที่ยกเลิกการสมัคร ${query.released} ที่นั่ง` : ""}`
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
  const weekEnd = hh69AddDays(week, 6) ?? week;
  const previousWeek = hh69AddDays(week, -7) ?? week;
  const nextWeek = hh69AddDays(week, 7) ?? week;

  return (
    <section className="mt-6 grid scroll-mt-24 gap-4" id="sessions">
      {message ? (
        <StatusBanner floating tone={successResults.has(result ?? "") ? "success" : "error"}>
          {message}
        </StatusBanner>
      ) : null}

      <div className={`${card} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
        <div>
          <h2 className="text-h3 font-semibold text-ink">ตารางเรียน</h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {sessionCount
              ? `มีคาบในระบบ ${sessionCount} คาบ กดอัปเดตเมื่อเพิ่มกลุ่มหรือผู้สมัคร (คาบที่มีอยู่แล้วไม่ถูกแก้ไข)`
              : "ยังไม่ได้สร้างตาราง กดสร้างเพื่อแตกกลุ่มเรียนเป็นคาบตามวันที่ และลงชื่อผู้เรียนทุกคนในคาบของกลุ่มตนเอง"}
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

      <nav aria-label="เลือกสัปดาห์" className="flex flex-wrap items-center justify-between gap-2">
        <Link className={buttonClass("ghost", "sm")} href={weekHref(previousWeek)}>
          <ChevronLeft className="size-4" aria-hidden="true" /> สัปดาห์ก่อน
        </Link>
        <p className="text-sm font-semibold text-ink">
          {formatThaiDateShort(week)} – {formatThaiDateShort(weekEnd)}
        </p>
        <Link className={buttonClass("ghost", "sm")} href={weekHref(nextWeek)}>
          สัปดาห์ถัดไป <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </nav>

      {days.size === 0 ? (
        <p className={`${card} text-sm text-ink-muted`}>ไม่มีคาบเรียนในสัปดาห์นี้</p>
      ) : (
        [...days.entries()].map(([day, list]) => (
          <section aria-label={formatThaiDateShort(day)} className={card} key={day}>
            <h3 className="font-semibold text-ink">{formatThaiDateShort(day)}</h3>
            <ul className="mt-3 grid gap-3">
              {list.map((session) => {
                const live = hh69LiveSeats(session.seats);
                const state = hh69SessionState(session, live.length);
                const started = new Date(session.starts_at) <= now;
                const canMark = session.status === "scheduled" && hh69CanMarkAttendance(session.starts_at, now);
                const takers = withCredit.filter((booking) => !live.some((seat) => seat.booking_id === booking.id));
                return (
                  <li className="rounded-lg border border-line p-3" id={`session-${session.id}`} key={session.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm">
                        <span className="font-semibold tabular-nums text-ink">
                          {hh69BangkokClock(session.starts_at)}–{hh69BangkokClock(session.ends_at)}
                        </span>{" "}
                        <span className="text-ink-muted">
                          · {session.kind === "makeup" ? "คาบสำรอง" : `${roundLabel(roundById.get(session.round_id ?? ""))} ครั้งที่ ${session.session_index}`}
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
                              {seat.source !== "schedule" ? <span className="ml-1 text-xs text-ink-subtle">({seat.source === "makeup" ? "คาบสำรอง" : "เข้าแทน"})</span> : null}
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
                        <form action={hh69CancelSession} className="flex flex-wrap items-end gap-2">
                          <input name="cohortId" type="hidden" value={cohortId} />
                          <input name="sessionId" type="hidden" value={session.id} />
                          <input name="week" type="hidden" value={week} />
                          <label className="block">
                            <span className={fieldLabel}>เหตุผล (ไม่บังคับ)</span>
                            <input className={fieldInputClass("sm")} disabled={disabled} maxLength={300} name="reason" placeholder="เช่น ฝนตก" />
                          </label>
                          <ConfirmSubmitButton
                            className={buttonClass("ghost", "sm")}
                            confirmLabel="ยกเลิกคาบ"
                            disabled={disabled}
                            message="ยกเลิกคาบนี้ทั้งคาบ ผู้เรียนทุกคนในคาบจะได้สิทธิ์คืน 1 คาบ"
                            title="ยกเลิกคาบเรียน"
                          >
                            ยกเลิกคาบ
                          </ConfirmSubmitButton>
                        </form>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <details className={card}>
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <CalendarPlus className="size-5 text-brand-600" aria-hidden="true" /> เปิดคาบสำรอง
        </summary>
        <p className="mt-1 text-sm text-ink-muted">เช่น วันเสาร์ 10:00-11:00 และ 11:00-12:00 แล้วเพิ่มผู้เรียนที่มีสิทธิ์คงเหลือเข้าคาบ</p>
        <form action={hh69CreateMakeupSession} className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:items-end">
          <input name="cohortId" type="hidden" value={cohortId} />
          <label className="block">
            <span className={fieldLabel}>วันที่</span>
            <input className={fieldInputClass("sm")} disabled={disabled} name="date" required type="date" />
          </label>
          <label className="block">
            <span className={fieldLabel}>เริ่ม</span>
            <input className={fieldInputClass("sm")} defaultValue="10:00" disabled={disabled} name="startTime" required type="time" />
          </label>
          <label className="block">
            <span className={fieldLabel}>จบ</span>
            <input className={fieldInputClass("sm")} defaultValue="11:00" disabled={disabled} name="endTime" required type="time" />
          </label>
          <label className="block">
            <span className={fieldLabel}>ที่นั่ง</span>
            <input className={fieldInputClass("sm")} defaultValue={2} disabled={disabled} max={20} min={1} name="capacity" type="number" />
          </label>
          <label className="block">
            <span className={fieldLabel}>ผู้สอน</span>
            <select className={fieldInputClass("sm")} defaultValue="" disabled={disabled} name="coachId">
              <option value="">ไม่ระบุ</option>
              {coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.nickname || coach.full_name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={fieldLabel}>สถานที่</span>
            <input className={fieldInputClass("sm")} disabled={disabled} maxLength={120} name="location" />
          </label>
          <SubmitButton className={`${buttonClass("primary", "sm")} sm:col-span-3 lg:col-span-6 lg:w-fit`} disabled={disabled}>
            <CalendarPlus className="size-4" aria-hidden="true" /> เปิดคาบสำรอง
          </SubmitButton>
        </form>
      </details>

      <details className={card}>
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <Users className="size-5 text-brand-600" aria-hidden="true" /> ผู้สอนประจำกลุ่ม
        </summary>
        <p className="mt-1 text-sm text-ink-muted">ผู้สอนที่เลือกจะเห็นคาบของกลุ่มในหน้าผู้สอน และเช็คชื่อผู้เรียนได้ เพิ่มผู้สอนได้ที่เมนูคอร์สเรียน</p>
        <ul className="mt-3 grid gap-2">
          {rounds.map((round) => (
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
                  defaultValue={(round as Hh69Round & { coach_id?: string | null }).coach_id ?? ""}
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
