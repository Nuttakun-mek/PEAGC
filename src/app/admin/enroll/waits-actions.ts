"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { hh69AdminHref, isHh69Id } from "@/lib/hh69/admin";
import { hh69Session } from "@/lib/hh69/db";
import { HH69_ADMIN_PATH } from "@/lib/hh69/types";
import { safeLessonsReturnTo, withStatus } from "@/lib/lessons/admin";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { logDbError } from "@/lib/supabase/errors";

const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

/** Back to the lesson calendar with the class panel open, or to the project's queue tab. */
async function answerWait(formData: FormData, rpc: "drop_wait" | "return_late_credit" | "seat_wait"): Promise<never> {
  const cohortId = String(formData.get("cohortId") ?? "");
  const credit = rpc === "return_late_credit";
  const target = String(formData.get(credit ? "seatId" : "waitId") ?? "");
  const returnTo = safeLessonsReturnTo(formData.get("returnTo"), "");
  if (!isHh69Id(cohortId)) redirect(`${HH69_ADMIN_PATH}?status=not-found`);
  await requireStaffClub(HH69_ADMIN_ROLES, HH69_ADMIN_PATH);
  const db = await hh69Session();
  const { data, error } = isHh69Id(target) ? await db.rpc(rpc, credit ? { target_seat: target } : { target_wait: target }) : { data: "not-found", error: null };
  if (error) logDbError(`hh69.${rpc}`, error);
  redirect(withStatus(returnTo || hh69AdminHref({ cohort: cohortId, hash: "waits", tab: "waits" }), `wait-${error ? "failed" : String(data)}`));
}

/** จัดให้เรียน: staff give the place themselves, in any order, any time before the class starts. */
export async function hh69SeatWait(formData: FormData) {
  await answerWait(formData, "seat_wait");
}

export async function hh69DropWait(formData: FormData) {
  await answerWait(formData, "drop_wait");
}

/** คืนสิทธิ์: a class the learner cancelled too late is theirs again to place. */
export async function hh69ReturnLateCredit(formData: FormData) {
  await answerWait(formData, "return_late_credit");
}
