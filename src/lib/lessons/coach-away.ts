// "วันที่ไม่ว่าง" of an instructor (public.lesson_coach_away, migration 20261223100000): days they
// cannot teach. Pure, so it is unit-tested; the reads are in coach-away-load.ts. Relative imports so
// vitest can load it without the "@/" alias.
import { addDays } from "./booking";

/** A row of public.lesson_coach_away. Days are Bangkok dates "YYYY-MM-DD", both ends included. */
export type CoachAway = { coach_id: string; ends_on: string; id: string; reason: string | null; starts_on: string };

/** A class or round still to come on one of an instructor's away days (public.coach_away_conflicts). */
export type CoachAwayConflict = {
  away_id: string;
  coach_id: string;
  coach_label: string;
  ends_at: string;
  item_id: string;
  kind: "class" | "round";
  starts_at: string;
  title: string;
};

/** The longest stretch one entry may cover, as the database allows (ends_on - starts_on <= 92). */
export const COACH_AWAY_MAX_DAYS = 93;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The form's days, checked like add_coach_away does: a start from today on, an end on or after it
 * (empty = the same day), at most 93 days. Answers the days or the error code the page shows.
 */
export function parseAwayDays(from: string, to: string, today: string): { from: string; to: string } | { error: "AWAY_PAST" | "AWAY_TOO_LONG" | "INVALID_DATE" } {
  const start = from.trim();
  const end = to.trim() || start;
  if (!DAY.test(start) || !DAY.test(end) || end < start) return { error: "INVALID_DATE" };
  if (start < today) return { error: "AWAY_PAST" };
  if (end > addDays(start, COACH_AWAY_MAX_DAYS - 1)) return { error: "AWAY_TOO_LONG" };
  return { from: start, to: end };
}

/** Is the instructor away on this Bangkok day? */
export function isAwayOn(rows: readonly Pick<CoachAway, "ends_on" | "starts_on">[], day: string) {
  return rows.some((row) => row.starts_on <= day && day <= row.ends_on);
}

/** The entry covering this day, if any (its reason is shown to staff). */
export function awayOn<T extends Pick<CoachAway, "ends_on" | "starts_on">>(rows: readonly T[], day: string): T | null {
  return rows.find((row) => row.starts_on <= day && day <= row.ends_on) ?? null;
}

/** Entries that are not over yet, soonest first: what the instructor still sees and may take back. */
export function upcomingAway<T extends Pick<CoachAway, "ends_on" | "starts_on">>(rows: readonly T[], today: string): T[] {
  return rows.filter((row) => row.ends_on >= today).sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.ends_on.localeCompare(b.ends_on));
}

/** How many days an entry covers (1 for a single day). */
export function awayDayCount(row: Pick<CoachAway, "ends_on" | "starts_on">) {
  return Math.round((Date.parse(`${row.ends_on}T00:00:00Z`) - Date.parse(`${row.starts_on}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * The overview's to-do line: how many classes and rounds sit on away days, who, and the first one
 * to open. Null when there is nothing to sort out.
 */
export function awayConflictSummary(rows: readonly CoachAwayConflict[]) {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const coaches = [...new Set(sorted.map((row) => row.coach_label))];
  return { coaches, count: sorted.length, first: sorted[0] };
}

/** True for the error the database raises when an away instructor is put on a class or round. */
export function isCoachAwayError(error: { message?: string | null } | null | undefined) {
  return Boolean(error?.message && /^\s*COACH_AWAY\b/.test(error.message));
}

/** /coach ?status= keys of the away list. */
export const coachAwayStatusMessages: Record<string, string> = {
  "away-added": "บันทึกวันที่ไม่ว่างแล้ว เจ้าหน้าที่จะไม่จัดคาบสอนให้คุณในวันนั้น",
  "away-added-clash": "บันทึกแล้ว แต่วันนั้นคุณมีคาบสอนอยู่ เจ้าหน้าที่ได้รับแจ้งเพื่อหาผู้สอนแทน ดูรายการด้านล่าง",
  "away-removed": "ลบวันที่ไม่ว่างแล้ว",
};
