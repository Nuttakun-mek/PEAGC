// Instructors opening their own teaching times (เปิดรอบสอนเอง). The database function
// coach_open_lesson_slot has the final say (switch, clashes, away days, closures); this checks the
// form first so a mistake is answered without a round trip. Error values are lesson RPC codes, so
// rpcErrorMessage() gives the Thai text for both.

import { addDays } from "./booking";

export type CoachOpenSettings = {
  /** The database has the migration (columns exist). */
  available: boolean;
  daysAhead: number;
  maxSeats: number;
  open: boolean;
};

export const defaultCoachOpenSettings: CoachOpenSettings = { available: true, daysAhead: 60, maxSeats: 6, open: false };

export const coachOpenLimits = {
  daysAhead: { max: 180, min: 1 },
  maxSeats: { max: 50, min: 1 },
} as const;

export const coachOpenStatusMessages: Record<string, string> = {
  "class-opened": "เปิดคาบสำรองแล้ว ผู้เรียนของโครงการที่มีสิทธิ์เหลือลงเองได้ทันที เจ้าหน้าที่ได้รับแจ้งแล้ว",
  "class-opened-told": "เปิดคาบสำรองแล้ว และแจ้งผู้เรียนที่ลงได้แล้ว ใครลงก่อนได้ก่อน เจ้าหน้าที่ได้รับแจ้งแล้ว",
  "class-removed": "ลบคาบสำรองที่เปิดไว้แล้ว",
  "slot-opened": "เปิดรอบสอนแล้ว สมาชิกจองได้ทันทีเมื่อช่วงเปิดจองของชมรมเปิดอยู่ เจ้าหน้าที่ได้รับแจ้งแล้ว",
  "slot-removed": "ลบรอบที่เปิดไว้แล้ว",
};

/** Project classes are capped at 20 seats (hh69.sessions). */
export const PROJECT_CLASS_MAX_SEATS = 20;

/** "club" = a club round members book; otherwise the project (hh69 cohort) id of a make-up class. */
export type CoachOpenTarget = { kind: "club"; programId: string } | { cohortId: string; kind: "project" };

export type CoachOpenInput = {
  bayLabel: string | null;
  capacity: number;
  date: string;
  end: string;
  note: string | null;
  start: string;
  target: CoachOpenTarget;
  venueId: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/**
 * Reads the form. `today` is the Bangkok date, `nowTime` the Bangkok "HH:MM" (a round today must
 * start later than now). Returns the first problem as a lesson RPC code.
 */
export function parseCoachOpenForm(
  form: Record<string, string>,
  settings: Pick<CoachOpenSettings, "daysAhead" | "maxSeats">,
  today: string,
  nowTime: string,
): { error: string } | { value: CoachOpenInput } {
  const targetValue = (form.target ?? "club").trim() || "club";
  let target: CoachOpenTarget;
  if (targetValue === "club") {
    const programId = (form.programId ?? "").trim();
    if (!UUID.test(programId)) return { error: "NO_PROGRAM" };
    target = { kind: "club", programId };
  } else if (UUID.test(targetValue)) {
    target = { cohortId: targetValue, kind: "project" };
  } else {
    return { error: "NO_PROJECT" };
  }
  const date = (form.date ?? "").trim();
  const start = (form.start ?? "").trim().slice(0, 5);
  const end = (form.end ?? "").trim().slice(0, 5);
  if (!DATE.test(date)) return { error: "INVALID_DATE" };
  if (!TIME.test(start) || !TIME.test(end)) return { error: "INVALID_TIME" };
  const length = minutes(end) - minutes(start);
  if (length < 30 || length > 240) return { error: "INVALID_TIME" };
  if (date < today || (date === today && start <= nowTime)) return { error: "SLOT_PAST" };
  if (date > addDays(today, settings.daysAhead)) return { error: "TOO_FAR" };
  const capacity = Number((form.capacity ?? "").trim());
  const maxSeats = target.kind === "project" ? Math.min(settings.maxSeats, PROJECT_CLASS_MAX_SEATS) : settings.maxSeats;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > maxSeats) return { error: "INVALID_SEATS" };
  const venue = (form.venueId ?? "").trim();
  if (venue && !UUID.test(venue)) return { error: "NO_VENUE" };
  // The venue line reads "สนาม · ช่อง 3", so a typed "ช่อง 3" keeps only "3".
  const bay = (form.bayLabel ?? "").trim().replace(/^ช่อง\s*/, "");
  const note = (form.note ?? "").trim();
  if (bay.length > 50 || note.length > 500) return { error: "TEXT_TOO_LONG" };
  return {
    value: {
      bayLabel: venue && bay ? bay : null,
      capacity,
      date,
      end,
      note: note || null,
      start,
      target,
      venueId: venue || null,
    },
  };
}

/** Settings row (maybe from a database without the columns) -> settings. */
export function parseCoachOpenSettings(row: { coach_open_days_ahead?: unknown; coach_open_max_seats?: unknown; coach_self_open?: unknown } | null): CoachOpenSettings {
  const clamp = (value: unknown, fallback: number, limits: { max: number; min: number }) => {
    const parsed = Number(value);
    return Number.isInteger(parsed) ? Math.min(limits.max, Math.max(limits.min, parsed)) : fallback;
  };
  return {
    available: true,
    daysAhead: clamp(row?.coach_open_days_ahead, defaultCoachOpenSettings.daysAhead, coachOpenLimits.daysAhead),
    maxSeats: clamp(row?.coach_open_max_seats, defaultCoachOpenSettings.maxSeats, coachOpenLimits.maxSeats),
    open: row?.coach_self_open === true,
  };
}
