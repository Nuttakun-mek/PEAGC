import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import type { DayClass, DayViewer } from "./day-board";
import { withoutEmptyNickname } from "./nickname";

/** Project classes of one day for the signed-in person. classes = null: this view is not theirs. */
export async function loadDay(supabase: SupabaseClient, day: string, viewer: DayViewer): Promise<{ classes: DayClass[] | null; failed: boolean }> {
  const { data, error } = await supabase.rpc("project_day", { target_day: day, viewer });
  if (!error) {
    const classes = (data as DayClass[] | null)?.map((item) => ({
      ...item,
      seats: item.seats.map((seat) => (seat.learner ? { ...seat, learner: withoutEmptyNickname(seat.learner) } : seat)),
    }));
    return { classes: classes ?? null, failed: false };
  }
  // Before migration 20261221100000 there is nothing to show.
  const missing = classifyDbError(error) === "schema-outdated";
  if (!missing) logDbError("project_day", error);
  return { classes: null, failed: !missing };
}
