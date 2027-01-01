import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { CourseTeeRow } from "@/lib/scoring/tees";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

// Tees of an event's course and the tee each registration plays, for the event page (ทีของผู้เล่น),
// pairing cards and the tee sheet. Loaded apart from the page's main queries so an older database
// (without event_registrations.course_tee_id) only hides this part.

type Client = Pick<SupabaseClient, "from">;

export type EventTee = Omit<CourseTeeRow, "course_rating"> & { archived_at: string | null; color: string | null; course_rating: number | null };

export type EventTees = {
  /** false when the database does not have the per-player tee column yet. */
  available: boolean;
  courseId: string | null;
  courseName: string | null;
  defaultTeeId: string | null;
  /** registration id -> own tee id and title prefix (of the member, else as typed on the sign-up form). */
  registrations: Map<string, { courseTeeId: string | null; titlePrefix: string | null }>;
  /** Active tees of the course, plus archived ones still in use; highest course rating first. */
  tees: EventTee[];
};

export async function loadEventTees(supabase: Client, clubId: string, eventId: string): Promise<EventTees> {
  const empty: EventTees = { available: false, courseId: null, courseName: null, defaultTeeId: null, registrations: new Map(), tees: [] };
  const [eventResult, registrationResult] = await Promise.all([
    supabase.from("events").select("course_id, course_tee_id, golf_courses(name)").eq("club_id", clubId).eq("id", eventId).maybeSingle(),
    supabase.from("event_registrations").select("id, course_tee_id, members(title_prefix), event_entries(title_prefix)").eq("club_id", clubId).eq("event_id", eventId).limit(2000),
  ]);
  for (const [context, error] of [["event_tees.event", eventResult.error], ["event_tees.registrations", registrationResult.error]] as const) {
    if (error && classifyDbError(error) !== "schema-outdated") logDbError(context, error);
  }
  if (eventResult.error || registrationResult.error) return empty;

  const event = eventResult.data as unknown as { course_id: string | null; course_tee_id: string | null; golf_courses: { name: string } | null } | null;
  const registrations = new Map(
    (
      (registrationResult.data ?? []) as unknown as {
        course_tee_id: string | null;
        event_entries: { title_prefix: string | null } | null;
        id: string;
        members: { title_prefix: string | null } | null;
      }[]
    ).map((row) => [row.id, { courseTeeId: row.course_tee_id, titlePrefix: row.members?.title_prefix ?? row.event_entries?.title_prefix ?? null }]),
  );

  let tees: EventTee[] = [];
  if (event?.course_id) {
    const { data, error } = await supabase
      .from("golf_course_tees")
      .select("id, course_id, name, color, course_rating, slope_rating, par, stroke_index, archived_at")
      .eq("course_id", event.course_id)
      .limit(50);
    if (error) logDbError("event_tees.tees", error);
    const used = new Set([event.course_tee_id, ...[...registrations.values()].map((row) => row.courseTeeId)]);
    tees = ((data ?? []) as (Omit<EventTee, "course_rating"> & { course_rating: number | string | null })[])
      .map((tee) => ({ ...tee, course_rating: tee.course_rating === null ? null : Number(tee.course_rating) }))
      .filter((tee) => !tee.archived_at || used.has(tee.id))
      .sort((a, b) => Number(b.course_rating ?? 0) - Number(a.course_rating ?? 0) || a.name.localeCompare(b.name, "th"));
  }

  return {
    available: true,
    courseId: event?.course_id ?? null,
    courseName: event?.golf_courses?.name ?? null,
    defaultTeeId: event?.course_tee_id ?? null,
    registrations,
    tees,
  };
}
