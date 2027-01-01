import { type Hh69Schedule, type Hh69SeriesRound, hh69RoundSessions } from "./series";
import { hh69DurationLabel } from "./when";

/**
 * Pair lessons (migration 20261219110000): helpers shared by the admin pages, the coach portal and
 * hh69.schedule_cohort. Pure, so they are unit-tested.
 */

export type Hh69SeatStatus = "booked" | "attended" | "late" | "absent" | "cancelled";

/** One regular session of a group as hh69.schedule_cohort expects it. */
export type Hh69PlannedSession = { ends_at: string; index: number; round_id: string; starts_at: string };

/**
 * Every regular session of every group, from the same series the public page shows. Passed to
 * hh69.schedule_cohort, which adds what is missing and never changes what exists.
 */
export function hh69PlanSessions(rounds: ReadonlyArray<Hh69SeriesRound & { id: string }>, schedule: Hh69Schedule): Hh69PlannedSession[] {
  return rounds.flatMap((round) =>
    hh69RoundSessions(round, schedule).map((session) => ({
      ends_at: session.endsAt,
      index: session.index,
      round_id: round.id,
      starts_at: session.startsAt,
    })),
  );
}

export const hh69SeatLabels: Record<Hh69SeatStatus, string> = {
  absent: "ขาด",
  attended: "มา",
  booked: "จองแล้ว",
  cancelled: "ยกเลิก",
  late: "สาย",
};

/** Seats that hold a place (everything but cancelled). */
export function hh69LiveSeats<T extends { status: Hh69SeatStatus }>(seats: readonly T[]) {
  return seats.filter((seat) => seat.status !== "cancelled");
}

/** What a class outside the group's own schedule is called: on top of the course, or using a credit. */
export function hh69OffScheduleName(session: { is_extra?: boolean | null }) {
  return session.is_extra ? "คาบพิเศษ" : "คาบสำรอง";
}

export type Hh69SessionState = "cancelled" | "full" | "open" | "short";

/**
 * How a session stands: cancelled; full (every seat taken); short (fewer learners than it needs to
 * run, e.g. one of two); open (enough to run, seats left — make-up sessions with more seats).
 */
export function hh69SessionState(session: { capacity: number; min_to_run: number; status: string }, liveSeats: number): Hh69SessionState {
  if (session.status === "cancelled") return "cancelled";
  if (liveSeats >= session.capacity) return "full";
  if (liveSeats < session.min_to_run) return "short";
  return "open";
}

/** When check-in opens unless the project says otherwise (hh69.cohorts.checkin_open_minutes). */
export const HH69_CHECKIN_MINUTES = 30;

/** Attendance can be marked from `minutes` before the start (same rule as hh69.mark_attendance). */
export function hh69CanMarkAttendance(startsAt: string, now: Date = new Date(), minutes: number = HH69_CHECKIN_MINUTES) {
  return now.getTime() >= new Date(startsAt).getTime() - minutes * 60_000;
}

/** "เช็กชื่อได้ตั้งแต่ 30 นาทีก่อนเริ่มคาบ" for the projects shown, given the minutes of each. */
export function hh69CheckinText(minutes: Iterable<number>) {
  const all = [...new Set(minutes)];
  const longest = all.length ? Math.max(...all) : HH69_CHECKIN_MINUTES;
  if (longest === 0) return "เช็กชื่อได้ตั้งแต่เวลาเริ่มคาบ";
  const before = `${hh69DurationLabel(longest).replace(/\.$/, ". ")}ก่อนเริ่มคาบ`;
  return all.length > 1 ? `เช็กชื่อได้เร็วสุด ${before} เวลาต่างกันตามโครงการ` : `เช็กชื่อได้ตั้งแต่ ${before}`;
}

/** Messages for the text answers of the hh69 session functions. */
export const hh69SessionResults: Record<string, string> = {
  "already-in": "ผู้เรียนคนนี้อยู่ในคาบนี้แล้ว",
  booked: "ลงชื่อผู้เรียนในคาบแล้ว",
  cancelled: "ยกเลิกที่นั่งแล้ว ผู้เรียนได้สิทธิ์คืน 1 คาบ",
  forbidden: "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้",
  full: "คาบนี้เต็มแล้ว",
  "coach-assigned": "เปลี่ยนผู้สอนของคาบนี้แล้ว ผู้เรียนที่เป็นสมาชิกและผู้สอนคนใหม่ได้รับแจ้งในแอป",
  "coach-away": "ผู้สอนคนนี้แจ้งว่าไม่ว่างวันนั้น เลือกผู้สอนคนอื่น",
  "coach-busy": "ผู้สอนคนนี้มีคาบสอนเวลาชนกันอยู่แล้ว เลือกคนอื่น",
  "coach-not-found": "ไม่พบผู้สอนคนนี้ หรือพักการสอนอยู่",
  "coach-same": "ผู้สอนคนนี้สอนคาบนี้อยู่แล้ว",
  "extra-no-credit": "คาบพิเศษไม่ได้ตัดสิทธิ์ จึงไม่ต้องให้สิทธิ์ชดเชย",
  invalid: "ข้อมูลไม่ถูกต้อง",
  "makeup-granted": "ให้สิทธิ์ชดเชย 1 คาบแล้ว เลือกผู้เรียนลงคาบอื่นได้เลย",
  "makeup-used": "สิทธิ์ชดเชยนี้ถูกใช้ลงคาบแล้ว ยกเลิกที่นั่งในคาบชดเชยก่อน แล้วลองอีกครั้ง",
  "makeup-withdrawn": "ถอนสิทธิ์ชดเชยแล้ว",
  marked: "บันทึกการเช็คชื่อแล้ว",
  "no-credit": "ผู้เรียนคนนี้ไม่มีสิทธิ์คงเหลือ",
  "not-absent": "ให้สิทธิ์ชดเชยได้เฉพาะคนที่เช็กชื่อว่าขาด",
  "not-active": "คาบหรือที่นั่งนี้ถูกยกเลิกแล้ว",
  "not-booked": "ที่นั่งนี้ไม่ได้อยู่ในสถานะจอง",
  "not-found": "ไม่พบรายการนี้",
  "other-cohort": "ผู้เรียนต้องอยู่ในโครงการเดียวกับคาบนี้",
  "pick-learner": "เลือกผู้เรียนก่อน",
  "session-cancelled": "ยกเลิกคาบแล้ว ผู้เรียนได้สิทธิ์คืน คนที่เป็นสมาชิกและผู้สอนได้รับแจ้งในแอป คนที่ยังไม่สมัครต้องโทรบอก",
  "note-removed": "ลบบันทึกแล้ว",
  "note-saved": "บันทึกแล้ว",
  "note-too-long": "บันทึกยาวเกิน 1,000 ตัวอักษร",
  overlap: "ผู้เรียนมีคาบอื่นในเวลาเดียวกัน",
  started: "คาบนี้เริ่มไปแล้ว",
  "too-early": "ยังไม่ถึงเวลาเช็กชื่อของคาบนี้",
  unchanged: "สถานะเดิม ไม่มีการเปลี่ยนแปลง",
};

/** Monday of the week of a Bangkok date "YYYY-MM-DD" (weeks run Monday to Sunday). */
export function hh69MondayOf(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  const weekday = (day.getUTCDay() + 6) % 7; // Monday = 0
  day.setUTCDate(day.getUTCDate() - weekday);
  return day.toISOString().slice(0, 10);
}

/** [from, to) instants of the Bangkok week starting on a Monday "YYYY-MM-DD". */
export function hh69WeekRange(monday: string) {
  const start = new Date(`${monday}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}
