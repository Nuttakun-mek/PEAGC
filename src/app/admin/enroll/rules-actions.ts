"use server";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import { hh69SafeReturnTo, hh69WithStatus, isHh69Id } from "@/lib/hh69/admin";
import { hh69LoadCohort } from "@/lib/hh69/admin-data";
import { hh69Session } from "@/lib/hh69/db";
import { changedMoveSets, loadLearnerRules, parseLearnerRules } from "@/lib/hh69/learner-rules";
import { HH69_ADMIN_PATH } from "@/lib/hh69/types";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { failureStatus, logDbError } from "@/lib/supabase/errors";

/** Same roles as hh69.is_admin() in the database; RLS stays the real guard. */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

/** "กติกาสำหรับผู้เรียน" on a project's settings tab: what learners may do themselves, and when check-in opens. */
export async function hh69SaveLearnerRules(formData: FormData) {
  const staff = await requireStaffClub(HH69_ADMIN_ROLES, HH69_ADMIN_PATH);
  const finish = (status: string): never => redirect(hh69WithStatus(hh69SafeReturnTo(formData.get("returnTo")), status));

  const cohortId = formData.get("cohortId");
  if (!isHh69Id(cohortId)) return finish("cohort-not-found");
  const parsed = parseLearnerRules(formData);
  if ("status" in parsed) return finish(parsed.status);
  const rules = parsed.value;

  const db = await hh69Session();
  const [cohort, before] = await Promise.all([hh69LoadCohort(db, cohortId), loadLearnerRules(db, cohortId)]);
  // Same projects as the page: the staff member's club, or none.
  if (!cohort.error && (!cohort.data || (staff.clubId && cohort.data.club_id && cohort.data.club_id !== staff.clubId))) return finish("cohort-not-found");
  if (before.state === "missing") return finish("db-outdated");
  if (cohort.error || before.state !== "ok") return finish("rules-failed");

  // The sets first: when they cannot be saved, "chosen" is not switched on with the old ones.
  const sets = rules.move_scope === "chosen" ? changedMoveSets(formData, before.rounds) : { value: new Map<number | null, string[]>() };
  if ("status" in sets) return finish(sets.status);
  for (const [moveSet, ids] of sets.value) {
    const { data, error } = await db.from("rounds").update({ move_set: moveSet }).eq("cohort_id", cohortId).in("id", ids).select("id");
    if (error || data?.length !== ids.length) {
      logDbError("hh69.rounds.move_set", error);
      return finish(error ? failureStatus("rules-failed", error) : "rules-failed");
    }
  }

  const { data: saved, error } = await db.from("cohorts").update(rules).eq("id", cohortId).select("id").maybeSingle();
  if (error || !saved) {
    logDbError("hh69.cohorts.rules", error);
    return finish(error ? failureStatus("rules-failed", error) : "permission-denied");
  }

  await recordAudit(staff.supabase, {
    action: "hh69_cohort.rules_updated",
    actorUserId: staff.userId,
    after: rules,
    before: before.rules,
    clubId: staff.clubId,
    entityId: cohortId,
    entityType: "hh69.cohorts",
    metadata: { move_sets: [...sets.value].map(([moveSet, rounds]) => ({ move_set: moveSet, rounds })), source: "admin.enroll" },
  });
  return finish("rules-saved");
}
