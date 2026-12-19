"use server";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { scoringRoles } from "@/lib/scoring/data";
import { failureStatus, logDbError } from "@/lib/supabase/errors";

const PATH = "/admin/events/handicap";

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function back(status: string): never {
  redirect(`${PATH}?status=${status}#settings`);
}

/** The club's handicap rules: exceptional score reduction and soft / hard cap. */
export async function saveHandicapSettings(formData: FormData) {
  const staff = await requireStaffClub(scoringRoles, PATH);
  const softCap = Number(str(formData, "softCap"));
  const hardCap = Number(str(formData, "hardCap"));
  if (!Number.isFinite(softCap) || softCap < 1 || softCap > 10 || !Number.isFinite(hardCap) || hardCap < 1 || hardCap > 15) {
    back("invalid-caps");
  }
  if (hardCap < softCap) back("caps-order");

  const after = {
    caps_enabled: formData.get("caps") === "on",
    esr_enabled: formData.get("esr") === "on",
    hard_cap: Math.round(hardCap * 10) / 10,
    soft_cap: Math.round(softCap * 10) / 10,
  };
  const { data: before } = await staff.supabase
    .from("club_handicap_settings")
    .select("esr_enabled, caps_enabled, soft_cap, hard_cap")
    .eq("club_id", staff.clubId)
    .maybeSingle();

  const { error } = await staff.supabase
    .from("club_handicap_settings")
    .upsert({ club_id: staff.clubId, ...after, updated_by: staff.userId }, { onConflict: "club_id" });
  if (error) {
    logDbError("handicap settings save", error);
    back(failureStatus("settings-failed", error));
  }

  await recordAudit(staff.supabase, {
    action: "club_handicap.settings_updated",
    actorUserId: staff.userId,
    after,
    before: before ?? null,
    clubId: staff.clubId,
    entityId: staff.clubId,
    entityType: "club_handicap_settings",
    metadata: { source: "admin.events.handicap" },
  });
  back("settings-saved");
}
