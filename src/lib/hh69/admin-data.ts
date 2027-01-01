import "server-only";

import type { PostgrestError } from "@supabase/supabase-js";

import { fetchAllRows } from "@/lib/supabase/fetch-all";

import { hh69AdminRoundLabel, hh69ApplicantName } from "./admin";
import type { hh69Session } from "./db";
import { type Hh69ApplicantMember, type Hh69MemberState, type Hh69ScheduleStatus, hh69MemberState } from "./project-flow";
import { hh69LoadCredits } from "./sessions";
import type { Hh69Booking, Hh69Cohort, Hh69Round, Hh69Settings } from "./types";

/**
 * Reads for /admin/enroll and its CSV export, always through the signed-in staff session
 * (`hh69Session()`), so RLS (hh69.is_admin()) decides what comes back.
 */
export type Hh69Db = Awaited<ReturnType<typeof hh69Session>>;

export const HH69_COHORT_COLUMNS =
  "id, club_id, slug, title, mode, open_at, close_at, max_per_person, terms_md, terms_version, must_scroll, member_lookup_url, member_lookup_label, require_nickname, require_member_no, require_line_id, require_roster, is_published, is_test, session_count, skip_dates, page_title, contact_text, created_at, updated_at";
export const HH69_ROUND_COLUMNS = "id, cohort_id, starts_at, ends_at, weekdays, coach, location, capacity, booked, is_open";
export const HH69_BOOKING_COLUMNS =
  "id, ref, cohort_id, round_id, emp_id, first_name, last_name, nickname, member_no, phone, line_id, terms_version, consented_at, created_at, cancelled_at, cancelled_by, cancel_reason, anonymized_at";

type Loaded<T> = { data: T; error: PostgrestError | null };

/** Cohorts of the staff member's club (and any without a club), newest first. */
export async function hh69LoadCohorts(db: Hh69Db, clubId: string | null): Promise<Loaded<Hh69Cohort[]>> {
  let query = db.from("cohorts").select(HH69_COHORT_COLUMNS);
  if (clubId) query = query.or(`club_id.eq.${clubId},club_id.is.null`);
  const { data, error } = await query.order("created_at", { ascending: false }).order("id").limit(200);
  return { data: (data ?? []) as Hh69Cohort[], error };
}

/** Every link name in use, all clubs included (a link name is unique across the table): for suggesting a free one. */
export async function hh69LoadSlugs(db: Hh69Db): Promise<Loaded<string[]>> {
  const { data, error } = await db.from("cohorts").select("slug").limit(1000);
  return { data: ((data ?? []) as { slug: string }[]).map((row) => row.slug), error };
}

export async function hh69LoadCohort(db: Hh69Db, cohortId: string): Promise<Loaded<Hh69Cohort | null>> {
  const { data, error } = await db.from("cohorts").select(HH69_COHORT_COLUMNS).eq("id", cohortId).maybeSingle();
  return { data: (data ?? null) as Hh69Cohort | null, error };
}

export async function hh69LoadRounds(db: Hh69Db, cohortId: string): Promise<Loaded<Hh69Round[]>> {
  const { data, error } = await db
    .from("rounds")
    .select(`${HH69_ROUND_COLUMNS}, coach_id`)
    .eq("cohort_id", cohortId)
    .order("starts_at", { ascending: true })
    .order("id")
    .limit(1000);
  return { data: (data ?? []) as Hh69Round[], error };
}

/** Every booking of a cohort in booking order, page by page (one response holds at most 1,000 rows). */
export async function hh69LoadBookings(db: Hh69Db, cohortId: string): Promise<Loaded<Hh69Booking[]>> {
  const { data, error } = await fetchAllRows<Hh69Booking>((from, to) =>
    db
      .from("bookings")
      .select(HH69_BOOKING_COLUMNS)
      .eq("cohort_id", cohortId)
      .order("created_at", { ascending: true })
      .order("ref")
      .order("id")
      .range(from, to),
  );
  return { data: data ?? [], error };
}

/** Group and seat counts of the listed projects, from one read of their groups. */
export async function hh69LoadProjectRounds(db: Hh69Db, cohortIds: string[]): Promise<Loaded<Pick<Hh69Round, "booked" | "capacity" | "cohort_id" | "is_open">[]>> {
  if (!cohortIds.length) return { data: [], error: null };
  const { data, error } = await fetchAllRows<Pick<Hh69Round, "booked" | "capacity" | "cohort_id" | "is_open">>((from, to) =>
    db.from("rounds").select("id, cohort_id, capacity, booked, is_open").in("cohort_id", cohortIds).order("id").range(from, to),
  );
  return { data: data ?? [], error };
}

/** The club member behind each application of a cohort, by employee code (empty before migration 20261221090000). */
export async function hh69LoadApplicantMembers(db: Hh69Db, cohortId: string): Promise<Loaded<Map<string, Hh69ApplicantMember>>> {
  const { data, error } = await db.rpc("applicant_members", { target_cohort: cohortId });
  return { data: new Map(((data ?? []) as Hh69ApplicantMember[]).map((row) => [row.booking_id, row])), error };
}

/** Running and coming projects of a club with learners not yet in a class or not yet members. */
export async function hh69LoadScheduleStatus(db: Hh69Db, clubId: string): Promise<Loaded<Hh69ScheduleStatus[]>> {
  const { data, error } = await db.rpc("schedule_status", { target_club: clubId });
  return { data: (data ?? []) as Hh69ScheduleStatus[], error };
}

/** Text of the pages without a project; a new project starts from it when there is no other project. */
export async function hh69LoadSettings(db: Hh69Db): Promise<Loaded<Hh69Settings | null>> {
  const { data, error } = await db.from("settings").select("page_title, contact_text").eq("id", true).maybeSingle();
  return { data: (data ?? null) as Hh69Settings | null, error };
}

/** PDPA tab: bookings of a cohort and how many still hold personal data (counts only, no rows). */
export async function hh69CountBookings(db: Hh69Db, cohortId: string) {
  const head = { count: "exact", head: true } as const;
  const [all, remaining] = await Promise.all([
    db.from("bookings").select("id", head).eq("cohort_id", cohortId),
    db.from("bookings").select("id", head).eq("cohort_id", cohortId).is("anonymized_at", null),
  ]);
  return { error: all.error ?? remaining.error, remaining: remaining.count ?? 0, total: all.count ?? 0 };
}

/** A learner of a project as the class form needs them. */
export type Hh69ClassLearner = { id: string; /** null: not known */ member: Hh69MemberState | null; name: string; remaining: number; roundId: string };
export type Hh69ClassGroup = { coach: string; id: string; label: string; place: string };
export type Hh69ClassProject = { groups: Hh69ClassGroup[]; id: string; learners: Hh69ClassLearner[] };

/** Groups and active learners (with credit left) of one project, for "สร้างรอบเรียน" of a project. */
export async function hh69LoadClassProject(db: Hh69Db, cohortId: string): Promise<Loaded<Hh69ClassProject>> {
  const [rounds, bookings, credits, members] = await Promise.all([hh69LoadRounds(db, cohortId), hh69LoadBookings(db, cohortId), hh69LoadCredits(db, cohortId), hh69LoadApplicantMembers(db, cohortId)]);
  return { data: hh69ClassProject(cohortId, rounds.data, bookings.data, (id) => credits.data.get(id)?.remaining ?? 0, members.error ? undefined : members.data), error: rounds.error ?? bookings.error ?? credits.error };
}

export function hh69ClassProject(cohortId: string, rounds: Hh69Round[], bookings: Hh69Booking[], remaining: (bookingId: string) => number, members?: ReadonlyMap<string, Hh69ApplicantMember>): Hh69ClassProject {
  const active = bookings.filter((row) => !row.cancelled_at && !row.anonymized_at);
  const used = new Set(active.map((row) => row.round_id));
  return {
    groups: rounds.filter((round) => used.has(round.id)).map((round) => ({ coach: round.coach, id: round.id, label: hh69AdminRoundLabel(round), place: round.location })),
    id: cohortId,
    learners: active.map((row) => ({ id: row.id, member: members ? hh69MemberState(members.get(row.id)) : null, name: hh69ApplicantName(row), remaining: remaining(row.id), roundId: row.round_id })),
  };
}
