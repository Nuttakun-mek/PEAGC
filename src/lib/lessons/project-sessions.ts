import { hh69BangkokClock, hh69BangkokDate } from "../hh69/admin";
import { realNickname } from "../hh69/nickname";
import { hh69OffScheduleName } from "../hh69/session-plan";
import { HH69_ADMIN_PATH } from "../hh69/types";
import { addDays } from "./booking";

/** "สมชาย (ชาย)", or the first name alone; number = which class of the course it is for them, "5/10". */
export type ProjectLearner = { /** ticked as not there */ absent?: boolean; name: string; number: string | null };

/** One class of a sign-up project (schema hh69), shown next to the club's own rounds in the lesson calendar. */
export type ProjectSession = {
  cancelled: boolean;
  /** the class was held and everyone in it is ticked (came, late or absent) */
  checked: boolean;
  capacity: number;
  coach: string | null;
  date: string;
  end_time: string;
  /** the same class on the project's own page */
  href: string;
  id: string;
  /** everyone in it */
  learners: ProjectLearner[];
  /** "คาบโครงการ", or what a class outside the schedule is called */
  kindLabel: string;
  /** which class of the group: "5/10"; null for one outside the schedule */
  number: string | null;
  start_time: string;
  taken: number;
  title: string;
  /** people in the queue for it */
  waiting: number;
};

type CohortName = { session_count?: number; title: string };
type ShortName = { first_name: string; nickname: string | null };

export type ProjectSessionRow = {
  capacity: number;
  coach_name: string | null;
  cohort_id: string;
  cohorts: CohortName | CohortName[] | null;
  ends_at: string;
  id: string;
  is_extra?: boolean;
  kind: string;
  session_index?: number | null;
  seats: Array<{ bookings?: ShortName | ShortName[] | null; id?: string; status: string }> | null;
  starts_at: string;
  status: string;
  /** from the queue, read apart from the classes */
  waiting?: number;
};

/** Monday of the week `date` is in. */
export function mondayOf(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function shortName(person: ShortName | null | undefined) {
  const first = person?.first_name.trim() ?? "";
  const nickname = realNickname(person?.nickname);
  return nickname && nickname !== first ? `${first} (${nickname})`.trim() : first;
}

/** Everyone the class has room for is in it: shown green. */
export const isFullClass = (session: Pick<ProjectSession, "cancelled" | "capacity" | "taken">) => !session.cancelled && session.capacity > 0 && session.taken >= session.capacity;

/** numberOf: "5/10" of a seat; without it the names stand alone. */
export function toProjectSession(row: ProjectSessionRow, { bypass = false, numberOf }: { bypass?: boolean; numberOf?: (seatId: string) => string | null } = {}): ProjectSession {
  const cohort = Array.isArray(row.cohorts) ? row.cohorts[0] : row.cohorts;
  const date = hh69BangkokDate(row.starts_at);
  const taken = (row.seats ?? []).filter((seat) => seat.status !== "cancelled");
  return {
    cancelled: row.status === "cancelled",
    capacity: row.capacity,
    checked: row.status !== "cancelled" && taken.length > 0 && taken.every((seat) => seat.status !== "booked"),
    coach: row.coach_name,
    date,
    end_time: hh69BangkokClock(row.ends_at),
    href: `${HH69_ADMIN_PATH}/${row.cohort_id}?tab=sessions&week=${mondayOf(date)}${bypass ? "&bypass=admin" : ""}#session-${row.id}`,
    id: row.id,
    learners: taken
      .map((seat) => ({ ...(seat.status === "absent" ? { absent: true } : {}), name: shortName(Array.isArray(seat.bookings) ? seat.bookings[0] : seat.bookings), number: (seat.id && numberOf?.(seat.id)) || null }))
      .filter((learner) => learner.name)
      .sort((a, b) => a.name.localeCompare(b.name, "th")),
    kindLabel: row.kind === "makeup" ? hh69OffScheduleName(row) : "คาบโครงการ",
    number: row.session_index && cohort?.session_count ? `${row.session_index}/${cohort.session_count}` : null,
    start_time: hh69BangkokClock(row.starts_at),
    taken: taken.length,
    title: cohort?.title ?? "โครงการรับสมัคร",
    waiting: row.waiting ?? 0,
  };
}

/** "รอ 2" while people queue for the class, "" otherwise. */
export const waitingNote = (session: Pick<ProjectSession, "cancelled" | "waiting">) => (session.cancelled || !session.waiting ? "" : `รอ ${session.waiting}`);

/** "สมชาย (ชาย) 5/10", with "ขาด" behind it for one who was not there */
export const learnerText = (learner: ProjectLearner) => [learner.name, learner.number, learner.absent ? "ขาด" : null].filter(Boolean).join(" ");

/** The group's own number, only while no learner carries one: their numbers may differ. */
export const groupNumber = (session: Pick<ProjectSession, "learners" | "number">) => (session.learners.some((learner) => learner.number) ? null : session.number);

/** "ว่าง 1", "รอ 2", "5/10 · ว่าง 2" when empty: the places left and who queues for it. */
export function projectNote(session: ProjectSession) {
  if (session.cancelled) return "";
  const free = session.capacity - session.taken;
  return [session.number ? groupNumber(session) : session.kindLabel, free > 0 ? `ว่าง ${free}` : "", waitingNote(session)].filter(Boolean).join(" · ");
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
        cohorts: { session_count: 10, title: "กอล์ฟคนละครึ่ง รุ่น 1" },
        ends_at: `${today}T20:00:00+07:00`,
        id: SAMPLE_PROJECT_SESSION_ID,
        kind: "regular",
        seats: [
          { bookings: { first_name: "สมาชิก", nickname: "หนึ่ง" }, id: "sample-1", status: "booked" },
          { bookings: { first_name: "ผู้เรียน", nickname: "สอง" }, id: "sample-2", status: "booked" },
        ],
        session_index: 5,
        starts_at: `${today}T19:00:00+07:00`,
        status: "scheduled",
      },
      { bypass: true, numberOf: (seat) => (seat === "sample-1" ? "5/10" : "4/10") },
    ),
  ];
}
