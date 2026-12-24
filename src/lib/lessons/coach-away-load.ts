import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import type { CoachAway, CoachAwayConflict } from "./coach-away";

// Reads of "วันที่ไม่ว่าง" (migration 20261223100000). Before the migration every read is empty.

const awayColumns = "id, coach_id, starts_on, ends_on, reason";

function quiet(context: string, error: { code?: string; message: string } | null) {
  if (error && classifyDbError(error) !== "schema-outdated") logDbError(context, error);
}

/** One instructor's away days that are not over yet (RLS: the instructor themselves, or staff). */
export async function loadCoachAway(supabase: SupabaseClient, coachId: string, today: string): Promise<CoachAway[]> {
  const { data, error } = await supabase.from("lesson_coach_away").select(awayColumns).eq("coach_id", coachId).gte("ends_on", today).order("starts_on").limit(100);
  quiet("lesson_coach_away", error);
  return (data ?? []) as CoachAway[];
}

/** Away days of these instructors that cover `day` (for the class panel's warning and the picker). */
export async function loadAwayOn(supabase: SupabaseClient, coachIds: readonly string[], day: string): Promise<CoachAway[]> {
  if (!coachIds.length) return [];
  const { data, error } = await supabase.from("lesson_coach_away").select(awayColumns).in("coach_id", [...coachIds]).lte("starts_on", day).gte("ends_on", day).limit(200);
  quiet("lesson_coach_away (day)", error);
  return (data ?? []) as CoachAway[];
}

/** Classes and rounds on away days: the club's (staff) or one instructor's own. */
export async function loadAwayConflicts(supabase: SupabaseClient, clubId: string, coachId: string | null = null): Promise<CoachAwayConflict[]> {
  const { data, error } = await supabase.rpc("coach_away_conflicts", { target_club: clubId, target_coach: coachId });
  quiet("coach_away_conflicts", error);
  return (data ?? []) as CoachAwayConflict[];
}
