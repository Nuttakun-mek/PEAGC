import "server-only";

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { type CoachCodeBook, type CoachCodeRow, type CoachType, DEFAULT_COACH_CODE_PREFIX } from "./coach-code";

/** Coach id -> code ("PEAGC-TP/GI-01") of the club. Empty before migration 20261222090000. */
export async function loadCoachCodes(supabase: SupabaseClient, clubId: string): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("lesson_coach_codes").select("coach_id, code").eq("club_id", clubId);
  if (error && classifyDbError(error) !== "schema-outdated") logDbError("lesson_coach_codes", error);
  return new Map(((data ?? []) as Pick<CoachCodeRow, "code" | "coach_id">[]).map((row) => [row.coach_id, row.code]));
}

/** Prefix, types and given numbers, for staff. book = null: hide everything about codes. */
export async function loadCoachCodeBook(supabase: SupabaseClient, clubId: string): Promise<{ book: CoachCodeBook | null; error: PostgrestError | null }> {
  const [settings, types, rows] = await Promise.all([
    supabase.from("lesson_coach_code_settings").select("prefix").eq("club_id", clubId).maybeSingle(),
    supabase.from("lesson_coach_types").select("id, code, name").eq("club_id", clubId).order("code"),
    supabase.from("lesson_coach_codes").select("coach_id, type_id, code_no, code").eq("club_id", clubId),
  ]);
  const error = settings.error ?? types.error ?? rows.error;
  if (error) return { book: null, error: classifyDbError(error) === "schema-outdated" ? null : error };
  return {
    book: {
      prefix: (settings.data as { prefix: string } | null)?.prefix ?? DEFAULT_COACH_CODE_PREFIX,
      rows: (rows.data ?? []) as CoachCodeRow[],
      types: (types.data ?? []) as CoachType[],
    },
    error: null,
  };
}
