"use server";

import { redirectAfterAction as redirect } from "@/lib/navigation";

import { requireStaffClub } from "@/lib/auth/staff";
import { getClubModules } from "@/lib/modules-server";
import { isModuleKey } from "@/lib/modules";

/** Only club owners/admins may open or close member-facing modules. */
const moduleAdminRoles = ["platform_owner", "club_admin"];
/** Pages besides /admin/settings that show a switch, and may be returned to. */
const switchPages = ["/admin/lessons?tab=courses", "/admin/lessons?tab=packages"];

export async function setModuleEnabled(formData: FormData) {
  const key = String(formData.get("module") ?? "");
  const enabled = formData.get("enabled") === "true";
  const page = switchPages.find((item) => item === formData.get("returnTo"));
  const back = (status: string, extra = "") => redirect(page ? `${page}&status=${status}` : `/admin/settings?status=${status}${extra}`);

  if (!isModuleKey(key)) {
    redirect("/admin/settings?status=invalid-module");
  }

  const staff = await requireStaffClub(moduleAdminRoles, "/admin/settings");
  const before = await getClubModules(staff.supabase, staff.clubId);

  const { error } = await staff.supabase.from("club_modules").upsert(
    { club_id: staff.clubId, enabled, module_key: key, updated_by: staff.userId },
    { onConflict: "club_id,module_key" },
  );

  if (error) {
    back("module-update-failed");
  }

  await staff.supabase.from("audit_logs").insert({
    action: enabled ? "club_module.opened" : "club_module.closed",
    actor_user_id: staff.userId,
    after_data: { enabled, module_key: key },
    before_data: { enabled: before[key], module_key: key },
    club_id: staff.clubId,
    entity_id: null,
    entity_type: "club_modules",
    metadata: { source: "admin.settings" },
  });

  back(enabled ? "module-opened" : "module-closed", `&module=${key}`);
}
