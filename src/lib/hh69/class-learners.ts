import { logDbError } from "@/lib/supabase/errors";

import { hh69SchemaMissing } from "./admin";
import type { Hh69Db } from "./admin-data";
import type { Hh69SeatStatus } from "./session-plan";

/** One learner in one class, as hh69.class_learners answers (migration 20261222110000). */
export type ClassLearner = {
  first_name: string;
  /** null: a class of another instructor */
  is_member: boolean | null;
  last_name: string;
  /** which class of the course this is for them; null for an extra class or an absence with a make-up */
  lesson_no: number | null;
  nickname: string | null;
  phone: string | null;
  /** classes left to place */
  remaining: number | null;
  seat_id: string;
  seat_status: Hh69SeatStatus;
  session_count: number;
  session_id: string;
};

/** "5/10" behind a learner's name. Learners of one class may be at different numbers. */
export const lessonNumber = (row: Pick<ClassLearner, "lesson_no" | "session_count"> | undefined) => (row?.lesson_no ? `${row.lesson_no}/${row.session_count}` : null);

/** By seat id. Empty before the migration: names are then shown without a number. */
export async function loadClassLearners(db: Hh69Db, sessionIds: Iterable<string>): Promise<Map<string, ClassLearner>> {
  const ids = [...new Set(sessionIds)];
  if (!ids.length) return new Map();
  const { data, error } = await db.rpc("class_learners", { session_ids: ids });
  if (error && !hh69SchemaMissing(error)) logDbError("hh69.class_learners", error);
  return new Map(((data ?? []) as ClassLearner[]).map((row) => [row.seat_id, row]));
}
