import "server-only";

import { type AuditClient, recordAudit } from "@/lib/audit";
import { failureStatus, logDbError } from "@/lib/supabase/errors";

import { hh69LoadCohort, type Hh69Db } from "./admin-data";
import { changedMoveSets, type LearnerRules, loadLearnerRules } from "./learner-rules";

/** Who saves: the hh69 client (their session, RLS), the public client for the audit log, and their club. */
export type Hh69RulesSaver = { audit: AuditClient; clubId: string | null; db: Hh69Db; userId: string };

/**
 * Writes the learner rules of one project (already parsed from the form) and the sets of its groups,
 * then the audit entry. Returns the status key: "rules-saved" or what went wrong. Shared by the
 * rules' own action and the one save of the settings page.
 */
export async function hh69WriteLearnerRules(saver: Hh69RulesSaver, cohortId: string, rules: LearnerRules, formData: FormData): Promise<string> {
  const { audit, clubId, db, userId } = saver;
  const [cohort, before] = await Promise.all([hh69LoadCohort(db, cohortId), loadLearnerRules(db, cohortId)]);
  // Same projects as the page: the staff member's club, or none.
  if (!cohort.error && (!cohort.data || (clubId && cohort.data.club_id && cohort.data.club_id !== clubId))) return "cohort-not-found";
  if (before.state === "missing") return "db-outdated";
  if (cohort.error || before.state !== "ok") return "rules-failed";

  // The sets first: when they cannot be saved, "chosen" is not switched on with the old ones.
  const sets = rules.move_scope === "chosen" ? changedMoveSets(formData, before.rounds) : { value: new Map<number | null, string[]>() };
  if ("status" in sets) return sets.status;
  for (const [moveSet, ids] of sets.value) {
    const { data, error } = await db.from("rounds").update({ move_set: moveSet }).eq("cohort_id", cohortId).in("id", ids).select("id");
    if (error || data?.length !== ids.length) {
      logDbError("hh69.rounds.move_set", error);
      return error ? failureStatus("rules-failed", error) : "rules-failed";
    }
  }

  const { data: saved, error } = await db.from("cohorts").update(rules).eq("id", cohortId).select("id").maybeSingle();
  if (error || !saved) {
    logDbError("hh69.cohorts.rules", error);
    return error ? failureStatus("rules-failed", error) : "permission-denied";
  }

  await recordAudit(audit, {
    action: "hh69_cohort.rules_updated",
    actorUserId: userId,
    after: rules,
    before: before.rules,
    clubId,
    entityId: cohortId,
    entityType: "hh69.cohorts",
    metadata: { move_sets: [...sets.value].map(([moveSet, rounds]) => ({ move_set: moveSet, rounds })), source: "admin.enroll" },
  });
  return "rules-saved";
}
