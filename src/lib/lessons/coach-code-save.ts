import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from "@/lib/audit";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { isUuid } from "./admin";
import { type SavedCode, coachCodeChanges, coachCodeFailure, parseCodeNo } from "./coach-code";

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();
const typeIdOf = (formData: FormData) => (isUuid(text(formData, "coachTypeId")) ? text(formData, "coachTypeId") : null);

/**
 * The code part of a form (instructor form, member edit form), after the rest is saved. null = done (or nothing to
 * do); otherwise why the code was not given. The form has no code fields before the migration.
 */
export async function saveCoachCode(
  supabase: SupabaseClient,
  { clubId, coachId, formData, saved, source = "admin.lessons", userId }: { clubId: string; coachId: string; formData: FormData; saved: SavedCode; source?: string; userId: string },
) {
  if (!formData.has("coachTypeId")) return null;
  const typeId = typeIdOf(formData);
  if (!typeId && text(formData, "coachTypeId")) return "type-not-found";
  const no = typeId ? parseCodeNo(text(formData, "coachCodeNo")) : null;
  if (no === "invalid") return "invalid";
  if (!coachCodeChanges(saved, typeId, no)) return null;

  const { data, error } = await supabase.rpc("set_lesson_coach_code", { new_no: no, new_type: typeId, target_coach: coachId });
  if (error) logDbError("set_lesson_coach_code", error);
  const problem = coachCodeFailure(data, error ? classifyDbError(error) : null);
  if (problem) return problem;

  const { data: given } = await supabase.from("lesson_coach_codes").select("type_id, code_no, code").eq("coach_id", coachId).maybeSingle();
  await recordAudit(supabase, {
    action: "lesson_coach.code_set",
    actorUserId: userId,
    after: given ?? { code_no: null, type_id: null },
    before: { code_no: saved.no, type_id: saved.typeId },
    clubId,
    entityId: coachId,
    entityType: "lesson_coaches",
    metadata: { source },
  });
  return null;
}
