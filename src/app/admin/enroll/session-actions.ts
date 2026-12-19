"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { hh69FromDateAndTime, isHh69Id } from "@/lib/hh69/admin";
import { HH69_ROUND_COLUMNS, hh69LoadCohort } from "@/lib/hh69/admin-data";
import { hh69Session } from "@/lib/hh69/db";
import { hh69PlanSessions } from "@/lib/hh69/session-plan";
import { hh69Schedule } from "@/lib/hh69/series";
import { HH69_ADMIN_PATH, type Hh69Round } from "@/lib/hh69/types";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { logDbError } from "@/lib/supabase/errors";

/**
 * Pair-lesson sessions (migration 20261219110000). Every write is a hh69.* function that checks
 * the caller itself (hh69.is_admin(), or the session's own coach for attendance); these actions
 * only gather the input and return to the page with the function's answer as ?status=.
 */

const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** Back to the sessions tab of the cohort with the result (keeps the week being viewed). */
function back(cohortId: string, status: string, week?: string, extra: Record<string, string> = {}): never {
  // "s-" keeps these apart from the project page's own statuses (shown by Hh69AdminSessions).
  const params = new URLSearchParams({ tab: "sessions", status: `s-${status}`, ...extra });
  if (week && /^\d{4}-\d{2}-\d{2}$/.test(week)) params.set("week", week);
  redirect(`${HH69_ADMIN_PATH}/${cohortId}?${params.toString()}#sessions`);
}

async function staffDb() {
  await requireStaffClub(HH69_ADMIN_ROLES, HH69_ADMIN_PATH);
  return hh69Session();
}

/** Creates the sessions of every group (and seats every learner in their group's sessions). */
export async function hh69GenerateSessions(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const db = await staffDb();
  const { data: cohort } = await hh69LoadCohort(db, cohortId);
  if (!cohort) back(cohortId, "not-found");
  const { data: rounds, error: roundsError } = await db.from("rounds").select(HH69_ROUND_COLUMNS).eq("cohort_id", cohortId).limit(1000);
  if (roundsError) {
    logDbError("hh69.generate_sessions rounds", roundsError);
    back(cohortId, "sessions-failed");
  }
  const plan = hh69PlanSessions((rounds ?? []) as Hh69Round[], hh69Schedule(cohort));
  const { data, error } = await db.rpc("schedule_cohort", { sessions: plan, target_cohort: cohortId });
  if (error) {
    logDbError("hh69.schedule_cohort", error);
    back(cohortId, "sessions-failed");
  }
  const result = (data ?? {}) as { released?: number; seats?: number; sessions?: number };
  back(cohortId, "sessions-generated", undefined, {
    made: String(result.sessions ?? 0),
    released: String(result.released ?? 0),
    seated: String(result.seats ?? 0),
  });
}

/** Attendance: มา / สาย / ขาด. Staff here; coaches use the same function from the coach portal. */
export async function hh69MarkAttendance(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const seatId = getString(formData, "seatId");
  const mark = getString(formData, "mark");
  const week = getString(formData, "week");
  if (!isHh69Id(cohortId) || !isHh69Id(seatId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const db = await staffDb();
  const { data, error } = await db.rpc("mark_attendance", { new_status: mark, target_seat: seatId });
  if (error) logDbError("hh69.mark_attendance", error);
  back(cohortId, error ? "sessions-failed" : String(data), week);
}

/** Cancels a learner's seat; their credit comes back and the seat opens for someone else. */
export async function hh69CancelSeat(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const seatId = getString(formData, "seatId");
  const week = getString(formData, "week");
  if (!isHh69Id(cohortId) || !isHh69Id(seatId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const db = await staffDb();
  const { data, error } = await db.rpc("cancel_seat", { target_seat: seatId, why: getString(formData, "reason").slice(0, 300) || null });
  if (error) logDbError("hh69.cancel_seat", error);
  back(cohortId, error ? "sessions-failed" : String(data), week);
}

/** Puts a learner of the same cohort with credit left into an open seat or a make-up session. */
export async function hh69BookSeat(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const sessionId = getString(formData, "sessionId");
  const bookingId = getString(formData, "bookingId");
  const week = getString(formData, "week");
  if (!isHh69Id(cohortId) || !isHh69Id(sessionId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  if (!isHh69Id(bookingId)) back(cohortId, "pick-learner", week);
  const db = await staffDb();
  const { data, error } = await db.rpc("book_seat", { target_booking: bookingId, target_session: sessionId });
  if (error) logDbError("hh69.book_seat", error);
  back(cohortId, error ? "sessions-failed" : String(data), week);
}

/** Cancels a whole session (weather, coach away…); every learner in it gets the credit back. */
export async function hh69CancelSession(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const sessionId = getString(formData, "sessionId");
  const week = getString(formData, "week");
  if (!isHh69Id(cohortId) || !isHh69Id(sessionId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const db = await staffDb();
  const { error } = await db.rpc("cancel_session", { target_session: sessionId, why: getString(formData, "reason").slice(0, 300) || null });
  if (error) logDbError("hh69.cancel_session", error);
  back(cohortId, error ? "sessions-failed" : "session-cancelled", week);
}

/** Opens a make-up session (e.g. Saturday 10-11) that learners with credit left can be put in. */
export async function hh69CreateMakeupSession(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const date = getString(formData, "date");
  const startsAt = hh69FromDateAndTime(date, getString(formData, "startTime"));
  const endsAt = hh69FromDateAndTime(date, getString(formData, "endTime"));
  const seats = Number(getString(formData, "capacity") || "2");
  const coachId = getString(formData, "coachId");
  if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) back(cohortId, "makeup-invalid");
  if (!Number.isInteger(seats) || seats < 1 || seats > 20) back(cohortId, "makeup-invalid");
  const db = await staffDb();
  const { error } = await db.rpc("create_makeup_session", {
    coach: isHh69Id(coachId) ? coachId : null,
    ends: endsAt,
    place: getString(formData, "location").slice(0, 120) || null,
    seats,
    starts: startsAt,
    target_cohort: cohortId,
  });
  if (error) logDbError("hh69.create_makeup_session", error);
  back(cohortId, error ? "sessions-failed" : "makeup-created", date);
}

/** A group's instructor (a club coach). Future sessions of the group follow; past ones keep theirs. */
export async function hh69SetRoundCoach(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const roundId = getString(formData, "roundId");
  const coachId = getString(formData, "coachId");
  if (!isHh69Id(cohortId) || !isHh69Id(roundId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const db = await staffDb();
  const { data, error } = await db.rpc("set_round_coach", { target_coach: isHh69Id(coachId) ? coachId : null, target_round: roundId });
  if (error) logDbError("hh69.set_round_coach", error);
  back(cohortId, error ? "sessions-failed" : String(data ?? "coach-set"));
}
