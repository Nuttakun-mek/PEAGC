import "server-only";

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import type { Hh69Db } from "./admin-data";
import type { Hh69SeatStatus } from "./session-plan";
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

/** How many sessions a cohort has (0 = not generated yet). */
export async function hh69CountSessions(db: Hh69Db, cohortId: string) {
  const { count, error } = await db.from("sessions").select("id", { count: "exact", head: true }).eq("cohort_id", cohortId);
  return { count: count ?? 0, error };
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

/** Classes of every project of the club starting in [from, to), for the lesson calendar (counts only, no names). */
export async function hh69LoadClubSessions(db: Hh69Db, clubId: string, from: string, to: string): Promise<Loaded<ProjectSessionRow[]>> {
  const { data, error } = await db
    .from("sessions")
    .select("id, cohort_id, kind, starts_at, ends_at, capacity, coach_name, status, cohorts!inner(title, club_id, is_published), seats(status)")
    .eq("cohorts.club_id", clubId)
    .gte("starts_at", from)
    .lt("starts_at", to)
    .order("starts_at", { ascending: true })
    .limit(500);
  // Sessions exist from the moment a group is added: a project still being prepared, with nobody in it, stays out of the calendar.
  const rows = ((data ?? []) as unknown as Array<ProjectSessionRow & { cohorts: { is_published: boolean } }>).filter((row) => row.cohorts.is_published || row.seats?.length);
  return { data: rows, error };
}
