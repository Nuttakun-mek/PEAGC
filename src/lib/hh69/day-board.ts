import type { Hh69SeatStatus } from "./session-plan";

/** One day of project classes as public.project_day returns it (migration 20261221100000). */

export type DayViewer = "coach" | "staff" | "student";

/** Staff and instructors get all of it; a learner gets it for their own seat and an empty object for the rest. */
export type DaySeat = { booking_id?: string; id?: string; learner?: string; mine?: boolean; /** "5/10": which class of the course it is for this learner */ number?: string | null; status?: Hh69SeatStatus };

export type DayClass = {
  capacity: number;
  coach: string | null;
  cohort_id: string;
  ends_at: string;
  id: string;
  is_extra: boolean;
  is_test: boolean;
  kind: string;
  location: string | null;
  /** the class of the instructor who is looking */
  own: boolean;
  project: string;
  seats: DaySeat[];
  session_index: number | null;
  starts_at: string;
};

/** The day asked for in the URL, or today. */
export function dayParam(value: string | null | undefined, today: string) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : today;
}

/** Totals above the list. "waiting" = started, but the learner is not ticked yet. */
export function daySummary(classes: readonly DayClass[], nowMs: number) {
  const total = { absent: 0, came: 0, classes: classes.length, learners: 0, waiting: 0 };
  for (const item of classes) {
    for (const seat of item.seats) {
      total.learners += 1;
      if (seat.status === "attended" || seat.status === "late") total.came += 1;
      else if (seat.status === "absent") total.absent += 1;
      else if (seat.status === "booked" && Date.parse(item.starts_at) <= nowMs) total.waiting += 1;
    }
  }
  return total;
}

export const dayFree = (item: Pick<DayClass, "capacity" | "seats">) => Math.max(0, item.capacity - item.seats.length);

/** Preview data (bypass mode), already cut down to what the viewer may see. */
export function sampleDay(day: string, viewer: DayViewer): DayClass[] {
  const make = (id: string, from: string, to: string, index: number, coach: string, learners: string[]): DayClass => ({
    capacity: 2,
    coach,
    cohort_id: "00000000-0000-4000-8000-000000000069",
    ends_at: `${day}T${to}:00+07:00`,
    id,
    is_extra: false,
    is_test: false,
    kind: "regular",
    location: "สนามไดรฟ์กอล์ฟตัวอย่าง",
    own: viewer === "coach" && id === "sample-1",
    project: "โครงการกอล์ฟตัวอย่าง",
    seats: learners.map((learner, seat) => {
      const mine = id === "sample-1" && seat === 0;
      if (viewer === "student") return mine ? { learner, mine, status: "booked" } : {};
      return { booking_id: `${id}-${seat}`, id: `${id}-${seat}`, learner, number: `${index + 4 - seat}/10`, status: "booked" };
    }),
    session_index: index,
    starts_at: `${day}T${from}:00+07:00`,
  });
  return [
    make("sample-1", "17:00", "18:00", 1, "โปรสมชาย", ["สมาชิก ตัวอย่างหนึ่ง", "ผู้เรียน ตัวอย่างสอง"]),
    make("sample-2", "18:15", "19:15", 1, "โปรสมหญิง", ["ผู้เรียน ตัวอย่างสาม"]),
  ];
}
