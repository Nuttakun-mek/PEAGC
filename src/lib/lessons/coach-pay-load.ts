import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import type { CoachPayCoach, CoachPayItem, CoachPayRun } from "./coach-pay";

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

type RunRow = {
  amount: number | string;
  approved_at: string;
  approved_by_name: string | null;
  classes: number;
  coach_id: string;
  hourly_rate: number | string;
  hours: number | string;
  paid_by_name: string | null;
  paid_note: string | null;
  paid_on: string | null;
};

/** The month's approvals and payments by instructor (migration 20261224130000). */
export async function loadCoachPayRuns(
  supabase: SupabaseClient,
  clubId: string,
  month: string,
): Promise<{ failed: boolean; outdated: boolean; runs: Map<string, CoachPayRun> }> {
  const { data, error } = await supabase.rpc("coach_pay_runs", { p_club: clubId, p_month: `${month}-01` });
  const outdated = error !== null && classifyDbError(error) === "schema-outdated";
  if (error && !outdated) logDbError("coach_pay_runs", error);
  const runs = new Map<string, CoachPayRun>();
  for (const row of (data ?? []) as RunRow[]) {
    runs.set(row.coach_id, {
      amount: Number(row.amount),
      approvedAt: row.approved_at,
      approvedByName: row.approved_by_name,
      classes: row.classes,
      coachId: row.coach_id,
      hours: Number(row.hours),
      paidByName: row.paid_by_name,
      paidNote: row.paid_note,
      paidOn: row.paid_on,
      rate: Number(row.hourly_rate),
    });
  }
  return { failed: error !== null && !outdated, outdated, runs };
}

export type MyCoachPayRun = { amount: number; approvedAt: string; hours: number; month: string; paidOn: string | null };

/** An instructor's own approved months, newest first (empty when none or not readable). */
export async function loadMyCoachPayRuns(supabase: SupabaseClient, coachId: string): Promise<MyCoachPayRun[]> {
  const { data, error } = await supabase.rpc("my_coach_pay_runs", { p_coach_id: coachId });
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("my_coach_pay_runs", error);
    return [];
  }
  return ((data ?? []) as Array<{ amount: number | string; approved_at: string; hours: number | string; month: string; paid_on: string | null }>).map((row) => ({
    amount: Number(row.amount),
    approvedAt: row.approved_at,
    hours: Number(row.hours),
    month: row.month.slice(0, 7),
    paidOn: row.paid_on,
  }));
}
