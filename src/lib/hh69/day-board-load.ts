import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { lessonNumber, loadClassLearners } from "./class-learners";
import type { DayClass, DayViewer } from "./day-board";
import { loadCheckinMinutes, type WithCheckinMinutes } from "./learner-rules";
import { withoutEmptyNickname } from "./nickname";

/** Project classes of one day for the signed-in person. classes = null: this view is not theirs. */
export async function loadDay(supabase: SupabaseClient, day: string, viewer: DayViewer): Promise<{ classes: Array<DayClass & WithCheckinMinutes> | null; failed: boolean }> {
  const { data, error } = await supabase.rpc("project_day", { target_day: day, viewer });
  if (!error) {
    const rows = data as DayClass[] | null;
    // Learners do not check anyone in, so their view does not need it.
    const db = supabase.schema("hh69");
    const [minutes, learners] =
      rows && viewer !== "student" ? await Promise.all([loadCheckinMinutes(db, rows.map((item) => item.cohort_id)), loadClassLearners(db, rows.map((item) => item.id))]) : [];
    const classes = rows?.map((item) => ({
      ...item,
      checkin_open_minutes: minutes?.get(item.cohort_id),
      seats: item.seats.map((seat) => (seat.learner ? { ...seat, learner: withoutEmptyNickname(seat.learner), number: lessonNumber(learners?.get(seat.id ?? "")) } : seat)),
    }));
    return { classes: classes ?? null, failed: false };
  }
  // Before migration 20261221100000 there is nothing to show.
  const missing = classifyDbError(error) === "schema-outdated";
  if (!missing) logDbError("project_day", error);
  return { classes: null, failed: !missing };
}
