"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { GRANTABLE_STAFF_ROLES } from "@/lib/auth/staff-roles";
import { logDbError } from "@/lib/supabase/errors";

const PAGE = "/admin/settings/staff";
const managerRoles = ["platform_owner", "club_admin"];

function back(status: string): never {
  redirect(`${PAGE}?status=${status}`);
}

const answers: Record<string, string> = {
  forbidden: "staff-forbidden",
  granted: "staff-granted",
  "last-manager": "staff-last-manager",
  "no-login": "staff-no-login",
  "not-active": "staff-not-active",
  "not-found": "staff-member-not-found",
  revoked: "staff-revoked",
  "role-not-allowed": "staff-role-not-allowed",
  unchanged: "staff-unchanged",
};

async function setRole(memberId: string, role: string, grant: boolean): Promise<never> {
  const staff = await requireStaffClub(managerRoles, PAGE);
  const { data, error } = await staff.supabase.rpc("set_staff_role", { p_grant: grant, p_member_id: memberId, p_role: role });
  if (error) {
    logDbError(`staff_role.${grant ? "grant" : "revoke"}`, error);
    back("staff-failed");
  }
  back(answers[String(data)] ?? "staff-failed");
}

/**
 * "ให้สิทธิ์": the member is typed or picked as "PEAGC-0101 · ชื่อ" (or just the number) and
 * looked up in the manager's club; the database checks the rest (manager, active, login).
 */
export async function grantStaffRole(formData: FormData) {
  const role = String(formData.get("role") ?? "");
  const typed = String(formData.get("member") ?? "").trim();
  if (!typed || !(GRANTABLE_STAFF_ROLES as readonly string[]).includes(role)) back("staff-missing");

  const staff = await requireStaffClub(managerRoles, PAGE);
  const code = typed.split("·")[0].trim().toUpperCase();
  const { data: found, error } = await staff.supabase
    .from("members")
    .select("id")
    .eq("club_id", staff.clubId)
    .is("archived_at", null)
    .eq("member_code", code)
    .limit(1)
    .maybeSingle();
  if (error) {
    logDbError("staff_role.find_member", error);
    back("staff-failed");
  }
  if (!found) back("staff-member-not-found");
  await setRole(found.id as string, role, true);
}

export async function revokeStaffRole(formData: FormData) {
  const role = String(formData.get("role") ?? "");
  const memberId = String(formData.get("memberId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(memberId) || !(GRANTABLE_STAFF_ROLES as readonly string[]).includes(role)) back("staff-missing");
  await setRole(memberId, role, false);
}
