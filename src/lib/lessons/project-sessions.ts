import { hh69BangkokClock, hh69BangkokDate } from "../hh69/admin";
import { hh69OffScheduleName } from "../hh69/session-plan";
import { HH69_ADMIN_PATH } from "../hh69/types";
import { addDays } from "./booking";

/** One class of a sign-up project (schema hh69), shown next to the club's own rounds in the lesson calendar. */
export type ProjectSession = {
  cancelled: boolean;
  capacity: number;
  coach: string | null;
  date: string;
  end_time: string;
  /** the same class on the project's own page */
  href: string;
  id: string;
  /** short names (nickname, else first name) of everyone in it */
  learners: string[];
  /** "คาบโครงการ", or what a class outside the schedule is called */
  kindLabel: string;
  start_time: string;
  taken: number;
  title: string;
};

type ShortName = { first_name: string; nickname: string | null };

export type ProjectSessionRow = {
  capacity: number;
  coach_name: string | null;
  cohort_id: string;
  cohorts: { title: string } | { title: string }[] | null;
  ends_at: string;
  id: string;
  is_extra?: boolean;
  kind: string;
  seats: Array<{ bookings?: ShortName | ShortName[] | null; status: string }> | null;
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
  const taken = (row.seats ?? []).filter((seat) => seat.status !== "cancelled");
  return {
    cancelled: row.status === "cancelled",
    capacity: row.capacity,
    coach: row.coach_name,
    date,
    end_time: hh69BangkokClock(row.ends_at),
    href: `${HH69_ADMIN_PATH}/${row.cohort_id}?tab=sessions&week=${mondayOf(date)}${bypass ? "&bypass=admin" : ""}#session-${row.id}`,
    id: row.id,
    learners: taken
      .map((seat) => (Array.isArray(seat.bookings) ? seat.bookings[0] : seat.bookings))
      .map((person) => person?.nickname?.trim() || person?.first_name.trim() || "")
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "th")),
    kindLabel: row.kind === "makeup" ? hh69OffScheduleName(row) : "คาบโครงการ",
    start_time: hh69BangkokClock(row.starts_at),
    taken: taken.length,
    title: cohort?.title ?? "โครงการรับสมัคร",
  };
}

/** "โปรจั๊ม (นายนรินทร์ …)" → "โปรจั๊ม": the part that fits in a calendar cell. */
export const shortCoach = (name: string | null) => name?.replace(/\s*\(.*$/, "").trim() || name;

/** Rounds and seats of some days together: the club's own rounds plus the project classes that still stand. */
export function withProjects(summary: { capacity: number; slots: number; taken: number }, sessions: readonly ProjectSession[]) {
  const active = sessions.filter((session) => !session.cancelled);
  return {
    capacity: summary.capacity + active.reduce((sum, session) => sum + session.capacity, 0),
    slots: summary.slots + active.length,
    taken: summary.taken + active.reduce((sum, session) => sum + session.taken, 0),
  };
}

export const SAMPLE_PROJECT_SESSION_ID = "00000000-0000-4000-8000-0000000000c1";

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
        id: SAMPLE_PROJECT_SESSION_ID,
        kind: "regular",
        seats: [
          { bookings: { first_name: "สมาชิก", nickname: "หนึ่ง" }, status: "booked" },
          { bookings: { first_name: "ผู้เรียน", nickname: "สอง" }, status: "booked" },
        ],
        starts_at: `${today}T19:00:00+07:00`,
        status: "scheduled",
      },
      true,
    ),
  ];
}
