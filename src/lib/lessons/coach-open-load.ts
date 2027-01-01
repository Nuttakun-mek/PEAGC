import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { type CoachOpenSettings, defaultCoachOpenSettings, parseCoachOpenSettings } from "./coach-open";

type Client = Pick<SupabaseClient, "from">;

/** The club's "เปิดรอบสอนเอง" settings. A database without the migration reads as off. Never throws. */
export async function loadCoachOpenSettings(client: Client, clubId: string): Promise<CoachOpenSettings> {
  const { data, error } = await client
    .from("lesson_booking_settings")
    .select("coach_self_open, coach_open_days_ahead, coach_open_max_seats")
    .eq("club_id", clubId)
    .maybeSingle();
  if (error) {
    const outdated = classifyDbError(error) === "schema-outdated";
    if (!outdated) logDbError("lessons.coach_open_settings", error);
    return { ...defaultCoachOpenSettings, available: !outdated };
  }
  return parseCoachOpenSettings(data as Record<string, unknown> | null);
}
