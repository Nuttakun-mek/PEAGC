"use server";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { scoringRoles } from "@/lib/scoring/data";
import { meritWeights, parsePointsTable } from "@/lib/scoring/merit";
import { failureStatus, logDbError } from "@/lib/supabase/errors";

const PATH = "/admin/events/merit";

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function back(year: string, status: string, anchor: string): never {
  const y = /^\d{4}$/.test(year) ? `year=${year}&` : "";
  redirect(`${PATH}?${y}status=${status}#${anchor}`);
}

/** The club's points rules for the Order of Merit. */
export async function saveMeritSettings(formData: FormData) {
  const year = str(formData, "year");
  const staff = await requireStaffClub(scoringRoles, PATH);
  const table = parsePointsTable(str(formData, "points"));
  if (table.error) back(year, "invalid-points", "settings");
  const participation = Number(str(formData, "participation") || "0");
  const bestOf = Number(str(formData, "bestOf") || "0");
  if (!Number.isInteger(participation) || participation < 0 || participation > 100) back(year, "invalid-participation", "settings");
  if (!Number.isInteger(bestOf) || bestOf < 0 || bestOf > 60) back(year, "invalid-best-of", "settings");

  const after = {
    basis: str(formData, "basis") === "flight" ? "flight" : "overall",
    best_of: bestOf,
    members_visible: formData.get("membersVisible") === "on",
    participation_points: participation,
    points: table.points,
  };
  const { data: before } = await staff.supabase
    .from("club_merit_settings")
    .select("points, participation_points, best_of, basis, members_visible")
    .eq("club_id", staff.clubId)
    .maybeSingle();

  const { error } = await staff.supabase
    .from("club_merit_settings")
    .upsert({ club_id: staff.clubId, ...after, updated_by: staff.userId }, { onConflict: "club_id" });
  if (error) {
    logDbError("merit settings save", error);
    back(year, failureStatus("settings-failed", error), "settings");
  }

  await recordAudit(staff.supabase, {
    action: "merit.settings_updated",
    actorUserId: staff.userId,
    after,
    before: before ?? null,
    clubId: staff.clubId,
    entityId: staff.clubId,
    entityType: "club_merit_settings",
    metadata: { source: "admin.events.merit" },
  });
  back(year, "settings-saved", "settings");
}

/** How much each published competition of the year counts (0 = not counted, 2 = double). */
export async function saveMeritWeights(formData: FormData) {
  const year = str(formData, "year");
  const staff = await requireStaffClub(scoringRoles, PATH);
  const wanted = new Map<string, number>();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("weight:")) continue;
    const weight = Number(value);
    if (!(meritWeights as readonly number[]).includes(weight)) back(year, "invalid-weight", "events");
    wanted.set(key.slice("weight:".length), weight);
  }
  if (!wanted.size) back(year, "weights-unchanged", "events");

  const { data: current, error: readError } = await staff.supabase
    .from("competitions")
    .select("id, name, merit_weight")
    .eq("club_id", staff.clubId)
    .in("id", [...wanted.keys()]);
  if (readError) {
    logDbError("merit weights read", readError);
    back(year, failureStatus("weights-failed", readError), "events");
  }

  let changed = 0;
  for (const row of (current ?? []) as { id: string; merit_weight: number | string; name: string }[]) {
    const weight = wanted.get(row.id);
    if (weight === undefined || Number(row.merit_weight) === weight) continue;
    const { error } = await staff.supabase.from("competitions").update({ merit_weight: weight }).eq("id", row.id).eq("club_id", staff.clubId);
    if (error) {
      logDbError("merit weight save", error);
      back(year, failureStatus("weights-failed", error), "events");
    }
    changed += 1;
    await recordAudit(staff.supabase, {
      action: "competition.merit_weight",
      actorUserId: staff.userId,
      after: { merit_weight: weight },
      before: { merit_weight: Number(row.merit_weight) },
      clubId: staff.clubId,
      entityId: row.id,
      entityType: "competitions",
      metadata: { name: row.name, source: "admin.events.merit" },
    });
  }
  back(year, changed ? "weights-saved" : "weights-unchanged", "events");
}
