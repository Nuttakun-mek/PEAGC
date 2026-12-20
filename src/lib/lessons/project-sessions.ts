import { hh69BangkokClock, hh69BangkokDate } from "../hh69/admin";
import { HH69_ADMIN_PATH } from "../hh69/types";
import { addDays } from "./booking";

/** One class of a sign-up project (schema hh69), shown next to the club's own rounds in the lesson calendar. */
export type ProjectSession = {
  cancelled: boolean;
  capacity: number;
  coach: string | null;
  date: string;
  end_time: string;
  /** the same class on the project's own page, where learners are checked in */
  href: string;
  id: string;
  makeup: boolean;
  start_time: string;
  taken: number;
  title: string;
};

export type ProjectSessionRow = {
  capacity: number;
  coach_name: string | null;
  cohort_id: string;
  cohorts: { title: string } | { title: string }[] | null;
  ends_at: string;
  id: string;
  kind: string;
  seats: Array<{ status: string }> | null;
  starts_at: string;
  status: string;
};

/** Monday of the week `date` is in. */
export function mondayOf(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function toProjectSession(row: ProjectSessionRow, bypass = false): ProjectSession {
  const cohort = Array.isArray(row.cohorts) ? row.cohorts[0] : row.cohorts;
  const date = hh69BangkokDate(row.starts_at);
  return {
    cancelled: row.status === "cancelled",
    capacity: row.capacity,
    coach: row.coach_name,
    date,
    end_time: hh69BangkokClock(row.ends_at),
    href: `${HH69_ADMIN_PATH}/${row.cohort_id}?tab=sessions&week=${mondayOf(date)}${bypass ? "&bypass=admin" : ""}#session-${row.id}`,
    id: row.id,
    makeup: row.kind === "makeup",
    start_time: hh69BangkokClock(row.starts_at),
    taken: (row.seats ?? []).filter((seat) => seat.status !== "cancelled").length,
    title: cohort?.title ?? "โครงการรับสมัคร",
  };
}

/** Preview data (bypass mode): one pair class this evening. */
export function sampleProjectSessions(today: string): ProjectSession[] {
  return [
    toProjectSession(
      {
        capacity: 2,
        coach_name: "โปรจั๊ม",
        cohort_id: "00000000-0000-4000-8000-000000000069",
        cohorts: { title: "กอล์ฟคนละครึ่ง รุ่น 1" },
        ends_at: `${today}T20:00:00+07:00`,
        id: "sample-project-session",
        kind: "regular",
        seats: [{ status: "booked" }, { status: "booked" }],
        starts_at: `${today}T19:00:00+07:00`,
        status: "scheduled",
      },
      true,
    ),
  ];
}
