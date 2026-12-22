"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { hh69SafeReturnTo, hh69WithStatus, isHh69Id } from "@/lib/hh69/admin";
import { hh69Session } from "@/lib/hh69/db";
import { parseLearnerRules } from "@/lib/hh69/learner-rules";
import { hh69WriteLearnerRules } from "@/lib/hh69/learner-rules-save";
import { HH69_ADMIN_PATH } from "@/lib/hh69/types";
import { redirectAfterAction as redirect } from "@/lib/navigation";

/** Same roles as hh69.is_admin() in the database; RLS stays the real guard. */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

/**
 * "กติกาสำหรับผู้เรียน" alone: what learners may do themselves, and when check-in opens. The
 * settings page saves them together with the rest of the project (hh69SaveProjectSettings).
 */
export async function hh69SaveLearnerRules(formData: FormData) {
  const staff = await requireStaffClub(HH69_ADMIN_ROLES, HH69_ADMIN_PATH);
  const finish = (status: string): never => redirect(hh69WithStatus(hh69SafeReturnTo(formData.get("returnTo")), status));

  const cohortId = formData.get("cohortId");
  if (!isHh69Id(cohortId)) return finish("cohort-not-found");
  const parsed = parseLearnerRules(formData);
  if ("status" in parsed) return finish(parsed.status);
  const saver = { audit: staff.supabase, clubId: staff.clubId as string | null, db: await hh69Session(), userId: staff.userId };
  return finish(await hh69WriteLearnerRules(saver, cohortId, parsed.value, formData));
}
