import "server-only";

import { logDbError } from "@/lib/supabase/errors";

import { hh69SchemaMissing } from "./admin";
import type { Hh69Db } from "./admin-data";
import type { CoachChange, CoachClassRow } from "./coach-calendar";
import { loadCheckinMinutes } from "./learner-rules";
import { HH69_CHECKIN_MINUTES } from "./session-plan";

/** Classes of one instructor on Bangkok days [from, to]. coachId null = the signed-in instructor. */
export async function loadCoachClasses(db: Hh69Db, coachId: string | null, from: string, to: string): Promise<{ failed: boolean; rows: CoachClassRow[] }> {
  const { data, error } = await db.rpc("coach_sessions", {
    from_at: `${from}T00:00:00+07:00`,
    target_coach: coachId,
    to_at: new Date(Date.parse(`${to}T00:00:00+07:00`) + 86_400_000).toISOString(),
  });
  const failed = Boolean(error) && !hh69SchemaMissing(error);
  if (failed) logDbError("hh69.coach_sessions", error);
  return { failed, rows: (data ?? []) as CoachClassRow[] };
}

/** The last two weeks. Empty before migration 20261222110000. */
export async function loadCoachChanges(db: Hh69Db, coachId: string | null): Promise<CoachChange[]> {
  const { data, error } = await db.rpc("coach_changes", { target_coach: coachId });
  if (error && !hh69SchemaMissing(error)) logDbError("hh69.coach_changes", error);
  return (data ?? []) as CoachChange[];
}

/** How long before this class check-in opens. hh69.coach_sessions does not say which project it belongs to, so that is read first. */
export async function loadClassCheckinMinutes(db: Hh69Db, sessionId: string): Promise<number> {
  const { data, error } = await db.from("sessions").select("cohort_id").eq("id", sessionId).maybeSingle();
  if (error) logDbError("hh69.sessions project", error);
  const cohortId = (data as { cohort_id: string } | null)?.cohort_id;
  return cohortId ? ((await loadCheckinMinutes(db, [cohortId])).get(cohortId) ?? HH69_CHECKIN_MINUTES) : HH69_CHECKIN_MINUTES;
}
