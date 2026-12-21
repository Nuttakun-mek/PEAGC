import "server-only";

import type { PostgrestError } from "@supabase/supabase-js";

import { logDbError } from "@/lib/supabase/errors";

import { type Hh69Db, HH69_ROUND_COLUMNS, hh69LoadCohort } from "./admin-data";
import { hh69Schedule } from "./series";
import { hh69PlanSessions } from "./session-plan";
import type { Hh69Round } from "./types";

export type Hh69SyncResult = { moved: number; released: number; removed: number; seats: number; sessions: number };

/**
 * Brings a project's class sessions in line with its groups and learners (hh69.schedule_cohort).
 * Called after every save that changes when a group meets, so staff never copy a schedule by hand;
 * applications take and give back their seats in the database (migration 20261221090000).
 */
export async function hh69SyncSchedule(db: Hh69Db, cohortId: string): Promise<{ error: PostgrestError | null; result: Hh69SyncResult | null }> {
  const { data: cohort, error: cohortError } = await hh69LoadCohort(db, cohortId);
  if (cohortError || !cohort) {
    if (cohortError) logDbError("hh69.sync_schedule cohort", cohortError);
    return { error: cohortError, result: null };
  }
  const { data: rounds, error: roundsError } = await db.from("rounds").select(HH69_ROUND_COLUMNS).eq("cohort_id", cohortId).limit(1000);
  if (roundsError) {
    logDbError("hh69.sync_schedule rounds", roundsError);
    return { error: roundsError, result: null };
  }
  const { data, error } = await db.rpc("schedule_cohort", {
    sessions: hh69PlanSessions((rounds ?? []) as Hh69Round[], hh69Schedule(cohort)),
    target_cohort: cohortId,
  });
  if (error) {
    logDbError("hh69.schedule_cohort", error);
    return { error, result: null };
  }
  const row = (data ?? {}) as Partial<Hh69SyncResult>;
  return { error: null, result: { moved: row.moved ?? 0, released: row.released ?? 0, removed: row.removed ?? 0, seats: row.seats ?? 0, sessions: row.sessions ?? 0 } };
}
