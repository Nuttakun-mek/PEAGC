"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { hh69FromDateAndTime, isHh69Id } from "@/lib/hh69/admin";
import { hh69Session } from "@/lib/hh69/db";
import { hh69SyncSchedule } from "@/lib/hh69/schedule-sync";
import { HH69_ADMIN_PATH } from "@/lib/hh69/types";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { hh69SessionResults } from "@/lib/hh69/session-plan";
import { lessonsAdminHref, safeLessonsReturnTo, withStatus } from "@/lib/lessons/admin";
import { isCoachAwayError } from "@/lib/lessons/coach-away";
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
  const { result } = await hh69SyncSchedule(db, cohortId);
  if (!result) back(cohortId, "sessions-failed");
  back(cohortId, "sessions-generated", undefined, {
    made: String(result.sessions),
    moved: String(result.moved),
    released: String(result.released),
    seated: String(result.seats),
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

/** Back to the page under /admin/lessons the form came from (day list, or the calendar with its panel open). */
function backToLessons(formData: FormData, result: string): never {
  redirect(withStatus(safeLessonsReturnTo(formData.get("returnTo"), lessonsAdminHref({ tab: "today" })), `day-${result}`));
}

/** The same from "วันนี้ใครเรียน" and the calendar's class panel. */
export async function hh69MarkDay(formData: FormData) {
  const seatId = getString(formData, "seatId");
  if (!isHh69Id(seatId)) backToLessons(formData, "not-found");
  const db = await staffDb();
  const { data, error } = await db.rpc("mark_attendance", { new_status: getString(formData, "mark"), target_seat: seatId });
  if (error) logDbError("hh69.mark_attendance (day)", error);
  backToLessons(formData, error ? "failed" : String(data));
}

/** Another instructor for one class, from the calendar's class panel or the request queue. */
export async function hh69SetClassCoach(formData: FormData) {
  const sessionId = getString(formData, "sessionId");
  const coachId = getString(formData, "coachId");
  if (!isHh69Id(sessionId)) backToLessons(formData, "not-found");
  if (!isHh69Id(coachId)) backToLessons(formData, "coach-not-found");
  const db = await staffDb();
  const { data, error } = await db.rpc("set_session_coach", { target_coach: coachId, target_session: sessionId });
  // The instructor said they are away that day (lesson_coach_away): the database refuses.
  if (isCoachAwayError(error)) backToLessons(formData, "coach-away");
  if (error) logDbError("hh69.set_session_coach", error);
  backToLessons(formData, error ? "failed" : String(data));
}

/** Make-up credit for an absence (give=1), or taking it back. */
export async function hh69GrantMakeup(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const seatId = getString(formData, "seatId");
  const week = getString(formData, "week");
  if (!isHh69Id(cohortId) || !isHh69Id(seatId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  const db = await staffDb();
  const { data, error } = await db.rpc("grant_makeup", { give: getString(formData, "give") === "1", target_seat: seatId });
  if (error) logDbError("hh69.grant_makeup", error);
  if (formData.has("returnTo")) backToLessons(formData, error ? "failed" : String(data));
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
  if (formData.has("returnTo")) backToLessons(formData, error ? "failed" : String(data));
  back(cohortId, error ? "sessions-failed" : String(data), week);
}

/** Puts a learner of the same cohort with credit left into an open seat or a make-up session. */
export async function hh69BookSeat(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const sessionId = getString(formData, "sessionId");
  const bookingId = getString(formData, "bookingId");
  const week = getString(formData, "week");
  if (!isHh69Id(cohortId) || !isHh69Id(sessionId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  if (!isHh69Id(bookingId)) {
    if (formData.has("returnTo")) backToLessons(formData, "pick-learner");
    back(cohortId, "pick-learner", week);
  }
  const db = await staffDb();
  const { data, error } = await db.rpc("book_seat", { target_booking: bookingId, target_session: sessionId });
  if (error) logDbError("hh69.book_seat", error);
  if (formData.has("returnTo")) backToLessons(formData, error ? "failed" : String(data));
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
  if (formData.has("returnTo")) backToLessons(formData, error ? "failed" : "session-cancelled");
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
  if (isCoachAwayError(error)) back(cohortId, "coach-away");
  if (error) logDbError("hh69.set_round_coach", error);
  back(cohortId, error ? "sessions-failed" : String(data ?? "coach-set"));
}

/** The same instructor for every group of a project: one press instead of one save per group. */
export async function hh69SetProjectCoach(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  const coachId = getString(formData, "coachId");
  if (!isHh69Id(cohortId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  if (!isHh69Id(coachId)) back(cohortId, "invalid");
  const db = await staffDb();
  const { data: rounds, error: loadError } = await db.from("rounds").select("id").eq("cohort_id", cohortId).limit(1000);
  if (loadError) logDbError("hh69.rounds (project coach)", loadError);
  if (!rounds?.length) back(cohortId, loadError ? "sessions-failed" : "not-found");
  for (const round of rounds) {
    const { data, error } = await db.rpc("set_round_coach", { target_coach: coachId, target_round: round.id });
    if (isCoachAwayError(error)) back(cohortId, "coach-away");
    if (error) logDbError("hh69.set_round_coach (project)", error);
    // Pressing again finishes the rest: groups already set stay set.
    if (error || data !== "coach-set") back(cohortId, error ? "sessions-failed" : String(data));
  }
  back(cohortId, "coach-set");
}

export type Hh69ProjectClassState = { error: string | null; problems: { bookingId: string; why: string }[] };

const projectClassErrors: Record<string, string> = {
  "coach-not-found": "ไม่พบผู้สอนที่เลือก หรือผู้สอนปิดใช้งานแล้ว",
  forbidden: hh69SessionResults.forbidden,
  invalid: "กรุณาตรวจเวลาและจำนวนที่นั่ง (1-20 และไม่น้อยกว่าจำนวนผู้เรียนที่เลือก)",
  learners: "ยังไม่ได้สร้างคาบ เพราะผู้เรียนบางคนลงคาบนี้ไม่ได้ เอาออกหรือเปลี่ยนเวลาแล้วลองอีกครั้ง",
  "not-found": "ไม่พบโครงการนี้",
  started: "เวลาเริ่มต้องเป็นเวลาที่ยังไม่ถึง",
};

/**
 * "สร้างรอบเรียน" for a project: opens the class and seats the chosen learners in one step
 * (hh69.create_project_class: all or none). Errors come back to the form, so nothing typed is lost.
 */
export async function hh69CreateProjectClass(_state: Hh69ProjectClassState, formData: FormData): Promise<Hh69ProjectClassState> {
  const fail = (error: string, problems: Hh69ProjectClassState["problems"] = []) => ({ error, problems });
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) return fail("กรุณาเลือกโครงการ");
  const date = getString(formData, "date");
  const startsAt = hh69FromDateAndTime(date, getString(formData, "startTime"));
  const endsAt = hh69FromDateAndTime(date, getString(formData, "endTime"));
  if (!startsAt || !endsAt) return fail("กรุณาเลือกวันและเวลา");
  const learners = [...new Set(formData.getAll("learners").map(String))].filter(isHh69Id);
  if (!learners.length) return fail("กรุณาเลือกผู้เรียนอย่างน้อย 1 คน");
  const seats = Number(getString(formData, "capacity"));
  if (!Number.isInteger(seats)) return fail(projectClassErrors.invalid);
  const coachId = getString(formData, "coachId");

  const db = await staffDb();
  const { data, error } = await db.rpc("create_project_class", {
    coach: isHh69Id(coachId) ? coachId : null,
    coach_label: getString(formData, "groupCoach").slice(0, 120) || null,
    ends: endsAt,
    extra: getString(formData, "kind") === "extra",
    learners,
    place: (getString(formData, "location") || getString(formData, "groupPlace")).slice(0, 120) || null,
    seats,
    starts: startsAt,
    target_cohort: cohortId,
  });
  if (error) {
    logDbError("hh69.create_project_class", error);
    return fail("สร้างคาบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
  }
  const answer = data as { problems?: { booking_id: string; why: string }[]; result: string };
  if (answer.result !== "created") {
    return fail(
      projectClassErrors[answer.result] ?? "สร้างคาบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
      (answer.problems ?? []).map((row) => ({ bookingId: row.booking_id, why: hh69SessionResults[row.why] ?? row.why })),
    );
  }
  redirect(lessonsAdminHref({ date, extra: { status: "project-class-created" } }));
}
