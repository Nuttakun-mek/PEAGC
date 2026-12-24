import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import type { MyProject } from "./project-flow";
import type { ClassRatingRow, CourseProgressRow, LearnerExtras } from "./learner-summary";

/**
 * The signed-in member's course figures and class ratings (migration 20261223110000). Empty when
 * they cannot be read (e.g. before the migration), so the page still shows the classes.
 */
export async function loadLearnerExtras(supabase: SupabaseClient): Promise<LearnerExtras> {
  const [progress, ratings] = await Promise.all([supabase.rpc("my_course_progress"), supabase.rpc("my_class_ratings")]);
  for (const [scope, result] of [["member.course_progress", progress], ["member.class_ratings", ratings]] as const) {
    if (result.error && classifyDbError(result.error) !== "schema-outdated") logDbError(scope, result.error);
  }
  return {
    progress: Object.fromEntries(((progress.data ?? []) as CourseProgressRow[]).map((row) => [row.booking_id, row])),
    ratings: Object.fromEntries(((ratings.data ?? []) as ClassRatingRow[]).map((row) => [row.seat_id, row])),
  };
}

/** The signed-in member's calendar token, or null when they have not made a link (or it cannot be read). */
export async function loadCalendarToken(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.rpc("my_calendar_token");
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("member.calendar_token", error);
    return null;
  }
  return typeof data === "string" ? data : null;
}

/** Preview (bypass mode): the sample course's figures, one class already rated. */
export function sampleLearnerExtras(projects: readonly MyProject[]): LearnerExtras {
  const progress: Record<string, CourseProgressRow> = {};
  const ratings: Record<string, ClassRatingRow> = {};
  for (const project of projects) {
    const held = project.lessons.filter((lesson) => lesson.status !== "booked");
    progress[project.bookingId] = {
      absent: project.absent,
      attended: project.attended,
      awaiting_check_in: 0,
      booking_id: project.bookingId,
      cancelled_late: 0,
      first_at: held[0]?.startsAt ?? null,
      last_at: held.at(-1)?.endsAt ?? null,
      late: 0,
      learner_name: "สมาชิกตัวอย่าง",
      makeup_granted: 0,
      remaining: project.remaining,
      required: project.sessionCount,
      upcoming: project.upcoming.length,
    };
    const first = held[0];
    if (first) ratings[first.id] = { comment: null, seat_id: first.id, stars: 5, updated_at: first.endsAt };
  }
  return { progress, ratings };
}
