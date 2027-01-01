"use server";

import {
  getId,
  getString,
  redirectBack,
  requireLessonAdminClub,
  rpcFailureStatus,
} from "@/app/admin/lessons/action-helpers";
import { recordAudit } from "@/lib/audit";
import { isCoachAwayError } from "@/lib/lessons/coach-away";
import { failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

// Coach leave / swap requests (lesson_coach_requests) in the admin calendar: approve or reject, and
// pick a coach for a round whose coach is on leave. The RPC writes its own audit row; the learners
// hear about a new coach from the database trigger (lesson_slot_coach_changed).

/** "อนุมัติ" / "ไม่อนุมัติ" (decide_lesson_coach_request). Swap: coachId defaults to the requested coach. */
export async function decideCoachRequest(formData: FormData) {
  const requestId = getId(formData, "requestId");
  const decision = getString(formData, "decision");
  const note = getString(formData, "note");
  if (!requestId) redirectBack(formData, "rpc:NO_REQUEST");
  if (decision !== "approve" && decision !== "reject") redirectBack(formData, "rpc:INVALID_DECISION");
  if (note.length > 500) redirectBack(formData, "rpc:TEXT_TOO_LONG");
  if (anyCorruptedText([note])) redirectBack(formData, "text-corrupted");

  const { supabase } = await requireLessonAdminClub();
  const approve = decision === "approve";
  const { data, error } = await supabase.rpc("decide_lesson_coach_request", {
    p_approve: approve,
    p_coach_id: approve ? getId(formData, "coachId") : null,
    p_note: note || null,
    p_request_id: requestId,
  });

  if (error) {
    logDbError("decide_lesson_coach_request", error);
    redirectBack(formData, rpcFailureStatus(error, "coach-request-failed"));
  }

  const result = (data ?? {}) as { needs_coach?: boolean };
  redirectBack(formData, !approve ? "coach-request-rejected" : result.needs_coach ? "coach-request-needs-coach" : "coach-request-approved");
}

/** A round without a coach (leave approved): put one of the club's coaches on it. */
export async function assignLessonSlotCoach(formData: FormData) {
  const slotId = getId(formData, "slotId");
  const coachId = getId(formData, "coachId");
  if (!slotId) redirectBack(formData, "slot-not-found");
  if (!coachId) redirectBack(formData, "slot-coach-missing");

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const [{ data: before }, { data: coach }] = await Promise.all([
    supabase.from("lesson_slots").select("id, coach_id, coach_name, status, title, lesson_date").eq("club_id", clubId).eq("id", slotId).is("archived_at", null).maybeSingle(),
    supabase.from("lesson_coaches").select("id, status").eq("club_id", clubId).eq("id", coachId).is("archived_at", null).maybeSingle(),
  ]);
  if (!before) redirectBack(formData, "slot-not-found");
  if (before.status === "cancelled") redirectBack(formData, "slot-already-cancelled");
  if (!coach || coach.status !== "active") redirectBack(formData, "rpc:NO_COACH");

  // coach_name is filled by the database from the coach row (lesson_slot_fill_names).
  const { data: after, error } = await supabase
    .from("lesson_slots")
    .update({ coach_id: coachId, updated_by: userId })
    .eq("club_id", clubId)
    .eq("id", slotId)
    .select("coach_id, coach_name")
    .maybeSingle();

  if (error || !after) {
    if (isCoachAwayError(error)) redirectBack(formData, "rpc:COACH_AWAY");
    if (error) logDbError("lesson_slots.assign_coach", error);
    redirectBack(formData, failureStatus("slot-update-failed", error));
  }

  await recordAudit(supabase, {
    action: "lesson_slot.coach_assigned",
    actorUserId: userId,
    after,
    before: { coach_id: before.coach_id, coach_name: before.coach_name },
    clubId,
    entityId: slotId,
    entityType: "lesson_slots",
    metadata: { lesson_date: before.lesson_date, source: "admin.lessons.coach_requests", title: before.title },
  });

  redirectBack(formData, "slot-coach-assigned");
}
