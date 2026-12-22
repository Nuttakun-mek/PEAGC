import type { LessonBookingRow, LessonSlotRow } from "@/lib/reports/aggregate";
import type { CoachSlotRow } from "@/lib/reports/lessons";

/** Project classes counted for the overview and the reports, without names (public.project_classes, migration 20261222190000). */
export type ProjectClassFigures = {
  absent: number;
  /** attended or late */
  came: number;
  capacity: number;
  coach_id: string | null;
  coach_name: string | null;
  cohort_id: string;
  ends_at: string;
  id: string;
  /** absent and no make-up given */
  open_absent: number;
  starts_at: string;
  status: string;
  title: string;
  unmarked: number;
};

const DAY = 86_400_000;
const bangkok = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
/** "2026-12-21" and "17:00" as the clock in Bangkok shows them. */
export const classDate = (iso: string) => bangkok(iso).slice(0, 10);
export const classTime = (iso: string) => bangkok(iso).slice(11, 16);

export const classPeople = (row: Pick<ProjectClassFigures, "absent" | "came" | "unmarked">) => row.unmarked + row.came + row.absent;
/** Everyone in the class is ticked off. */
export const classChecked = (row: ProjectClassFigures) => row.unmarked === 0 && classPeople(row) > 0;

export type ProjectOverview = {
  /** over the last seven days */
  absent: number;
  openAbsent: number;
  /** places taken in classes still ahead */
  seatsAhead: number;
  today: { checked: number; classes: number; people: number };
  /** classes over with someone not ticked off; oldest first */
  unchecked: ProjectClassFigures[];
};

export function projectOverview(rows: readonly ProjectClassFigures[], nowMs: number): ProjectOverview {
  const live = rows.filter((row) => row.status !== "cancelled" && classPeople(row) > 0);
  const today = classDate(new Date(nowMs).toISOString());
  const todays = live.filter((row) => classDate(row.starts_at) === today);
  const week = live.filter((row) => Date.parse(row.starts_at) <= nowMs && Date.parse(row.starts_at) > nowMs - 7 * DAY);
  const sum = (list: ProjectClassFigures[], value: (row: ProjectClassFigures) => number) => list.reduce((total, row) => total + value(row), 0);
  return {
    absent: sum(week, (row) => row.absent),
    openAbsent: sum(week, (row) => row.open_absent),
    seatsAhead: sum(live.filter((row) => Date.parse(row.starts_at) > nowMs), (row) => row.unmarked),
    today: { checked: todays.filter(classChecked).length, classes: todays.length, people: sum(todays, classPeople) },
    unchecked: live.filter((row) => row.unmarked > 0 && Date.parse(row.ends_at) <= nowMs).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
  };
}

/** The same classes in the shape the reports count club rounds in: a project stands where a course does. */
export function projectReportRows(rows: readonly ProjectClassFigures[]): { bookings: LessonBookingRow[]; coachSlots: CoachSlotRow[]; slots: LessonSlotRow[] } {
  // A class nobody is in is an open place in the timetable, not a class that was taught.
  const used = rows.filter((row) => classPeople(row) > 0);
  const status = (row: ProjectClassFigures) => (row.status === "cancelled" ? "cancelled" : "open");
  const times = (row: ProjectClassFigures, state: string, count: number) => Array.from({ length: count }, () => ({ slot_id: row.id, status: state }));
  return {
    bookings: used.flatMap((row) => [...times(row, "booked", row.unmarked), ...times(row, "attended", row.came), ...times(row, "no_show", row.absent)]),
    coachSlots: used.map((row) => ({
      coach_id: row.coach_id,
      coach_name: row.coach_name,
      end_time: classTime(row.ends_at),
      lesson_date: classDate(row.starts_at),
      start_time: classTime(row.starts_at),
      status: status(row),
    })),
    slots: used.map((row) => ({
      capacity: row.capacity,
      id: row.id,
      lesson_date: classDate(row.starts_at),
      program_id: row.cohort_id,
      program_name: row.title,
      status: status(row),
    })),
  };
}
