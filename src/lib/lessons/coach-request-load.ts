import "server-only";

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { hh69SchemaMissing } from "@/lib/hh69/admin";
import { logDbError } from "@/lib/supabase/errors";

import { type CoachRequestRow, type CoachRequestSlot, type RequestClassRow, coachRequestColumns, coachRequestSlotColumns, requestClassSlot } from "./coach-requests";

/** lesson_coach_requests as read, with the round embedded; a project class has none and is read apart. */
export type RawCoachRequest = Omit<CoachRequestRow, "slot" | "slot_id"> & { lesson_slots?: CoachRequestSlot | CoachRequestSlot[] | null; slot_id: string | null };

/** Adds the project classes, which sit in another schema and cannot be embedded. Rows whose class is gone are left out. */
export async function withRequestClasses(supabase: SupabaseClient, rows: readonly RawCoachRequest[]): Promise<CoachRequestRow[]> {
  const ids = rows.filter((row) => row.session_id).map((row) => row.id);
  const classes = new Map<string, RequestClassRow>();
  if (ids.length) {
    const { data, error } = await supabase.schema("hh69").rpc("request_classes", { request_ids: ids });
    if (error && !hh69SchemaMissing(error)) logDbError("hh69.request_classes", error);
    for (const row of (data ?? []) as RequestClassRow[]) classes.set(row.request_id, row);
  }
  return rows.flatMap(({ lesson_slots: slot, ...row }): CoachRequestRow[] => {
    if (!row.session_id) return row.slot_id ? [{ ...row, slot: (Array.isArray(slot) ? slot[0] : slot) ?? null, slot_id: row.slot_id }] : [];
    const found = classes.get(row.id);
    return found ? [{ ...row, slot: requestClassSlot(found), slot_id: row.session_id }] : [];
  });
}

/**
 * Coach leave / swap requests for rounds and project classes from `today` on: pending ones and
 * approved ones (a leave without a replacement leaves the round without a coach). Before the
 * 20261126090000 migration the table is missing (schema-outdated): the page shows the usual banner
 * and no queue.
 */
export async function loadCoachRequests(supabase: SupabaseClient, clubId: string, today: string): Promise<{ error: PostgrestError | null; requests: CoachRequestRow[] }> {
  const query = (columns: string) => supabase.from("lesson_coach_requests").select(columns).eq("club_id", clubId).in("status", ["pending", "approved"]);
  const newest = { ascending: false };
  const [rounds, classes] = await Promise.all([
    query(`${coachRequestColumns}, lesson_slots!inner(${coachRequestSlotColumns})`).gte("lesson_slots.lesson_date", today).order("created_at", newest).limit(200),
    query(coachRequestColumns).not("session_id", "is", null).order("created_at", newest).limit(200),
  ]);
  const requests = await withRequestClasses(supabase, [...((rounds.data ?? []) as unknown as RawCoachRequest[]), ...((classes.data ?? []) as unknown as RawCoachRequest[])]);
  return { error: rounds.error ?? classes.error, requests: requests.filter((row) => !row.session_id || (row.slot?.lesson_date ?? "") >= today) };
}
