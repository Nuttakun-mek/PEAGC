import { logDbError } from "@/lib/supabase/errors";

import { hh69SchemaMissing } from "./admin";
import type { Hh69Db } from "./admin-data";

/** One learner's note in a class, as hh69.class_notes_for answers (migration 20261222190000). */
export type ClassNote = {
  /** when that earlier class was */
  last_at: string | null;
  /** the newest note of an earlier class */
  last_note: string | null;
  note: string | null;
  seat_id: string;
  /** the learner reads it on their own page */
  shown: boolean | null;
};

export const CLASS_NOTE_MAX = 1000;

/** By seat id. Empty for someone who may not read them, and before the migration. */
export async function loadClassNotes(db: Hh69Db, sessionIds: string[]): Promise<Map<string, ClassNote>> {
  if (!sessionIds.length) return new Map();
  const { data, error } = await db.rpc("class_notes_for", { session_ids: sessionIds });
  if (error && !hh69SchemaMissing(error)) logDbError("hh69.class_notes_for", error);
  return new Map(((data ?? []) as ClassNote[]).map((row) => [row.seat_id, row]));
}
