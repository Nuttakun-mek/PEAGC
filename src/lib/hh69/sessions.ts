import "server-only";

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import type { Hh69Db } from "./admin-data";
import type { Hh69SeatStatus } from "./session-plan";
import type { Hh69Booking } from "./types";
import type { ProjectSessionRow } from "../lessons/project-sessions";

/** Pair-lesson sessions and seats (migration 20261219110000), read through the caller's session (RLS). */

export type Hh69SeatRow = {
  booking_id: string;
  checked_in_at: string | null;
  id: string;
  /** staff gave a make-up for this absence: the seat no longer uses one of the learner's classes */
  makeup_granted_at: string | null;
  source: "makeup" | "refill" | "schedule" | "staff";
  status: Hh69SeatStatus;
};

export type Hh69SessionRow = {
  cancel_reason: string | null;
  capacity: number;
  coach_id: string | null;
  coach_name: string | null;
  cohort_id: string;
  ends_at: string;
  id: string;
  /** given on top of the course: takes no credit */
  is_extra: boolean;
  kind: "makeup" | "regular";
  location: string | null;
  min_to_run: number;
  round_id: string | null;
  seats: Hh69SeatRow[];
  session_index: number | null;
  starts_at: string;
  status: "cancelled" | "scheduled";
};

export type Hh69CreditRow = {
  absent: number;
  attended: number;
  awaiting_check_in: number;
  booking_id: string;
  /** classes given on top of the course (not in the other numbers) */
  extra: number;
  late: number;
  makeup_granted: number;
  remaining: number;
  required: number;
  upcoming: number;
};

export type Hh69Coach = { full_name: string; id: string; nickname: string | null };

const SESSION_COLUMNS =
  "id, cohort_id, round_id, kind, is_extra, session_index, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, status, cancel_reason, seats(id, booking_id, status, source, checked_in_at, makeup_granted_at)";

type Loaded<T> = { data: T; error: PostgrestError | null };

/** Sessions of a cohort starting in [from, to), oldest first, with their seats. */
export async function hh69LoadSessions(db: Hh69Db, cohortId: string, from: string, to: string): Promise<Loaded<Hh69SessionRow[]>> {
  const { data, error } = await db
    .from("sessions")
    .select(SESSION_COLUMNS)
    .eq("cohort_id", cohortId)
    .gte("starts_at", from)
    .lt("starts_at", to)
    .order("starts_at", { ascending: true })
    .order("id")
    .limit(500);
  return { data: (data ?? []) as Hh69SessionRow[], error };
}

/** One class with the people in it, for the panel of the lesson calendar. */
export type Hh69ClassDetail = Omit<Hh69SessionRow, "seats"> & {
  /** the class's own instructor and place, else its group's */
  coach: string | null;
  place: string | null;
  seats: Array<Hh69SeatRow & { booking: Pick<Hh69Booking, "first_name" | "last_name" | "nickname" | "phone"> }>;
  title: string;
};

/** Null when there is no such class in the club. */
export async function hh69LoadClass(db: Hh69Db, clubId: string, sessionId: string): Promise<Loaded<Hh69ClassDetail | null>> {
  const { data, error } = await db
    .from("sessions")
    .select(`${SESSION_COLUMNS.replace("seats(", "seats(booking:bookings!inner(first_name, last_name, nickname, phone), ")}, rounds(coach, location), cohorts!inner(title, club_id)`)
    .eq("id", sessionId)
    .eq("cohorts.club_id", clubId)
    .maybeSingle();
  if (!data) return { data: null, error };
  const { cohorts, rounds, ...row } = data as unknown as Omit<Hh69ClassDetail, "coach" | "place" | "title"> & {
    cohorts: { title: string };
    rounds: { coach: string | null; location: string | null } | null;
  };
  return { data: { ...row, coach: row.coach_name ?? rounds?.coach ?? null, place: row.location ?? rounds?.location ?? null, title: cohorts.title }, error };
}

/** How many sessions a cohort has (0 = not generated yet). */
export async function hh69CountSessions(db: Hh69Db, cohortId: string) {
  const { count, error } = await db.from("sessions").select("id", { count: "exact", head: true }).eq("cohort_id", cohortId);
  return { count: count ?? 0, error };
}

const UPCOMING_LIMIT = 1000;

/** Start times of a project's own classes still ahead, per group. null when there are too many to be sure. */
export async function hh69LoadUpcoming(db: Hh69Db, cohortId: string, from: string): Promise<Loaded<Map<string, string[]> | null>> {
  const { data, error } = await db
    .from("sessions")
    .select("round_id, starts_at")
    .eq("cohort_id", cohortId)
    .eq("kind", "regular")
    .eq("status", "scheduled")
    .gt("starts_at", from)
    .order("starts_at", { ascending: true })
    .limit(UPCOMING_LIMIT);
  const rows = (data ?? []) as { round_id: string | null; starts_at: string }[];
  if (error || rows.length >= UPCOMING_LIMIT) return { data: null, error };
  const byRound = new Map<string, string[]>();
  for (const row of rows) if (row.round_id) byRound.set(row.round_id, [...(byRound.get(row.round_id) ?? []), row.starts_at]);
  return { data: byRound, error: null };
}

/** Credit of every active learner of a cohort (hh69.booking_credits). */
export async function hh69LoadCredits(db: Hh69Db, cohortId: string): Promise<Loaded<Map<string, Hh69CreditRow>>> {
  const { data, error } = await db
    .from("booking_credits")
    .select("booking_id, required, attended, late, absent, upcoming, awaiting_check_in, remaining, extra, makeup_granted")
    .eq("cohort_id", cohortId)
    .limit(2000);
  return { data: new Map(((data ?? []) as Hh69CreditRow[]).map((row) => [row.booking_id, row])), error };
}

/** The coach's own sessions (RLS lets a coach read only those) in [from, to). */
export async function hh69LoadCoachSessions(db: Hh69Db, from: string, to: string): Promise<Loaded<Hh69SessionRow[]>> {
  const { data, error } = await db
    .from("sessions")
    .select(SESSION_COLUMNS)
    .gte("starts_at", from)
    .lt("starts_at", to)
    .eq("status", "scheduled")
    .order("starts_at", { ascending: true })
    .limit(200);
  return { data: (data ?? []) as Hh69SessionRow[], error };
}

/** Active coaches of the club, for picking a group's or a session's instructor. */
export async function hh69LoadCoaches(supabase: SupabaseClient, clubId: string | null): Promise<Hh69Coach[]> {
  if (!clubId) return [];
  const { data } = await supabase.from("lesson_coaches").select("id, full_name, nickname").eq("club_id", clubId).eq("status", "active").order("full_name");
  return (data ?? []) as Hh69Coach[];
}

/** Classes of every project of the club starting in [from, to), for the lesson calendar with the names shown on it. */
export async function hh69LoadClubSessions(db: Hh69Db, clubId: string, from: string, to: string): Promise<Loaded<ProjectSessionRow[]>> {
  const { data, error } = await db
    .from("sessions")
    .select("id, cohort_id, kind, is_extra, session_index, starts_at, ends_at, capacity, coach_name, status, cohorts!inner(title, session_count, club_id, is_published), seats(status, bookings(first_name, nickname))")
    .eq("cohorts.club_id", clubId)
    .gte("starts_at", from)
    .lt("starts_at", to)
    .order("starts_at", { ascending: true })
    .limit(500);
  // Sessions exist from the moment a group is added: a project still being prepared, with nobody in it, stays out of the calendar.
  const rows = ((data ?? []) as unknown as Array<ProjectSessionRow & { cohorts: { is_published: boolean } }>).filter((row) => row.cohorts.is_published || row.seats?.length);
  return { data: rows, error };
}
