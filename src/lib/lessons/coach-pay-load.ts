import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import type { CoachPayCoach, CoachPayItem } from "./coach-pay";

// Reads of the instructors' pay (migration 20261223100000). The rates table is closed to direct
// reads: everything goes through functions that check who is asking.

/** One instructor's hourly rate, for themselves or staff who may see pay. Null: not set (or not allowed). */
export async function loadCoachRate(supabase: SupabaseClient, coachId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc("lesson_coach_rate", { p_coach_id: coachId });
  if (error && classifyDbError(error) !== "schema-outdated") logDbError("lesson_coach_rate", error);
  return data === null || data === undefined ? null : Number(data);
}

/** Everything the month's summary needs. `failed`: something could not be read (the page says so). */
export async function loadCoachPay(
  supabase: SupabaseClient,
  clubId: string,
  month: string,
  codes: ReadonlyMap<string, string>,
): Promise<{ coaches: CoachPayCoach[]; failed: boolean; items: CoachPayItem[]; outdated: boolean; rates: Map<string, number> }> {
  const [items, rates, coaches] = await Promise.all([
    supabase.rpc("coach_pay_month", { p_club: clubId, p_month: `${month}-01` }),
    supabase.rpc("lesson_coach_rates", { p_club: clubId }),
    supabase.from("lesson_coaches").select("id, full_name, nickname, member_id").eq("club_id", clubId).order("full_name"),
  ]);
  const errors = [items.error, rates.error, coaches.error].filter((error) => error !== null);
  const outdated = errors.some((error) => classifyDbError(error) === "schema-outdated");
  for (const error of errors) if (classifyDbError(error) !== "schema-outdated") logDbError("coach pay", error);
  return {
    coaches: ((coaches.data ?? []) as Array<{ full_name: string; id: string; member_id: string | null; nickname: string | null }>).map((row) => ({
      code: codes.get(row.id) ?? null,
      id: row.id,
      label: row.nickname ? `${row.full_name} (${row.nickname})` : row.full_name,
      memberId: row.member_id,
    })),
    failed: errors.length > 0 && !outdated,
    items: (items.data ?? []) as CoachPayItem[],
    outdated,
    rates: new Map(((rates.data ?? []) as Array<{ coach_id: string; hourly_rate: number | string }>).map((row) => [row.coach_id, Number(row.hourly_rate)])),
  };
}
