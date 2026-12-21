"use server";

import {
  getId,
  getNumberOrNull,
  getString,
  redirectBack,
  requireLessonAdminClub,
  rpcFailureStatus,
} from "@/app/admin/lessons/action-helpers";
import { recordAudit } from "@/lib/audit";
import { parseCreditDelta } from "@/lib/lessons/admin";
import { parseCodePrefix, parseTypeLetters, parseTypeName } from "@/lib/lessons/coach-code";
import { saveCoachCode } from "@/lib/lessons/coach-code-save";
import { classifyDbError, failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

// Packages, coaches, venues and credit adjustments of /admin/lessons.
// Writes go through the signed-in user's client (RLS: lesson staff).

const packagesTab = "/admin/lessons?tab=packages";
const coachesTab = "/admin/lessons?tab=coaches";
/** After a save the row is shown folded ("#…-row"); "#coach-<id>" would open its edit form again (EditRow). */
const coachRow = (id: string) => `${coachesTab}#coach-${id}-row`;
const venueRow = (id: string) => `${coachesTab}#venue-${id}-row`;
/** The folded section "รูปแบบรหัสผู้สอน" (LessonsOpenHash unfolds it again after a save). */
const codeFormat = `${coachesTab}#instructor-codes`;

function intIn(value: number | null, min: number, max: number) {
  return value !== null && Number.isInteger(value) && value >= min && value <= max;
}

// ---------- packages ----------

export async function saveLessonPackage(formData: FormData) {
  const packageId = getId(formData, "packageId");
  const back = `${packagesTab}#${packageId ? `package-${packageId}` : "packages"}`;
  const name = getString(formData, "name");
  const credits = getNumberOrNull(formData, "credits");
  const validDays = getNumberOrNull(formData, "validDays");
  const price = getNumberOrNull(formData, "price") ?? 0;
  const maxPerMember = getNumberOrNull(formData, "maxPerMember");

  if (!name) redirectBack(formData, "package-missing", back);
  if (!intIn(credits, 1, 1000)) redirectBack(formData, "package-credits-invalid", back);
  if (!intIn(validDays, 1, 3650)) redirectBack(formData, "package-days-invalid", back);
  if (!(price >= 0)) redirectBack(formData, "package-price-invalid", back);
  if (maxPerMember !== null && !intIn(maxPerMember, 1, 1000)) redirectBack(formData, "package-limit-invalid", back);
  if (anyCorruptedText([name, getString(formData, "description")])) redirectBack(formData, "text-corrupted", back);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const programId = getId(formData, "programId");
  if (programId) {
    const { data: program } = await supabase.from("lesson_programs").select("id").eq("club_id", clubId).eq("id", programId).is("archived_at", null).maybeSingle();
    if (!program) redirectBack(formData, "program-not-found", back);
  }

  const payload = {
    credits,
    description: getString(formData, "description") || null,
    max_per_member: maxPerMember,
    name,
    price,
    program_id: programId,
    status: getString(formData, "status") === "inactive" ? "inactive" : "active",
    updated_by: userId,
    valid_days: validDays,
  };

  if (packageId) {
    const { data: before } = await supabase.from("lesson_packages").select("*").eq("club_id", clubId).eq("id", packageId).maybeSingle();
    if (!before) redirectBack(formData, "package-not-found", back);
    const { error } = await supabase.from("lesson_packages").update(payload).eq("club_id", clubId).eq("id", packageId);
    if (error) {
      logDbError("lesson_packages.update", error);
      redirectBack(formData, failureStatus("package-save-failed", error), back);
    }
    await recordAudit(supabase, { action: "lesson_package.updated", actorUserId: userId, after: payload, before, clubId, entityId: packageId, entityType: "lesson_packages", metadata: { source: "admin.lessons" } });
    redirectBack(formData, "package-saved", back);
  }

  const { data: created, error } = await supabase
    .from("lesson_packages")
    .insert({ ...payload, club_id: clubId, created_by: userId })
    .select("id")
    .single();
  if (error || !created) {
    logDbError("lesson_packages.create", error);
    redirectBack(formData, failureStatus("package-save-failed", error), back);
  }
  await recordAudit(supabase, { action: "lesson_package.created", actorUserId: userId, after: payload, clubId, entityId: created.id, entityType: "lesson_packages", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "package-created", `${packagesTab}#package-${created.id}`);
}

/** Archive (stop selling, hide) or restore a package. Bought enrollments keep working. */
export async function setLessonPackageArchived(formData: FormData) {
  const packageId = getId(formData, "packageId");
  const archive = formData.get("archive") === "1";
  if (!packageId) redirectBack(formData, "package-not-found", packagesTab);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const payload = archive
    ? { archived_at: new Date().toISOString(), status: "inactive", updated_by: userId }
    : { archived_at: null, status: "inactive", updated_by: userId };
  const { data: saved, error } = await supabase
    .from("lesson_packages")
    .update(payload)
    .eq("club_id", clubId)
    .eq("id", packageId)
    .select("id")
    .maybeSingle();
  if (error || !saved) {
    logDbError("lesson_packages.archive", error);
    redirectBack(formData, error ? failureStatus("package-save-failed", error) : "package-not-found", packagesTab);
  }
  await recordAudit(supabase, { action: archive ? "lesson_package.archived" : "lesson_package.restored", actorUserId: userId, after: payload, clubId, entityId: packageId, entityType: "lesson_packages", metadata: { source: "admin.lessons" } });
  redirectBack(formData, archive ? "package-archived" : "package-restored", `${packagesTab}#packages`);
}

// ---------- credits ----------

/** Adds or removes credits for one member (admin_adjust_lesson_credits; a note is required). */
export async function adjustLessonCredits(formData: FormData) {
  const memberId = getId(formData, "memberId");
  const note = getString(formData, "note");
  const parsed = parseCreditDelta(formData.get("delta"));
  const validDays = getNumberOrNull(formData, "validDays");
  const back = `${packagesTab}#credits`;

  if (!memberId) redirectBack(formData, "rpc:NOT_MEMBER", back);
  if ("error" in parsed) redirectBack(formData, `credits-invalid:${parsed.error}`, back);
  if (!note) redirectBack(formData, "rpc:NOTE_REQUIRED", back);
  if (validDays !== null && !intIn(validDays, 1, 3650)) redirectBack(formData, "rpc:INVALID_DAYS", back);
  if (anyCorruptedText([note])) redirectBack(formData, "text-corrupted", back);

  const { supabase } = await requireLessonAdminClub();
  const { data, error } = await supabase.rpc("admin_adjust_lesson_credits", {
    p_delta: parsed.delta,
    p_enrollment_id: getId(formData, "enrollmentId"),
    p_member_id: memberId,
    p_note: note,
    p_valid_days: validDays,
  });
  if (error) {
    logDbError("admin_adjust_lesson_credits", error);
    redirectBack(formData, rpcFailureStatus(error, "credits-adjust-failed"), back);
  }
  // The RPC writes the ledger row, the audit row and the member's notification.
  const remaining = Number((data as { credits_remaining?: number } | null)?.credits_remaining ?? 0);
  redirectBack(formData, `credits-adjusted:${parsed.delta}:${Number.isFinite(remaining) ? remaining : 0}`, back);
}

// ---------- coaches ----------

/**
 * Instructors are members of the type "ผู้สอน" (public.set_member_type adds and removes them), so
 * this only edits what belongs to teaching: nickname, biography, pause and number. Name and phone
 * follow the member; an old row without a member still has its own.
 */
export async function saveLessonCoach(formData: FormData) {
  const coachId = getId(formData, "coachId");
  const back = `${coachesTab}#coach-${coachId ?? ""}`;
  if (!coachId) redirectBack(formData, "coach-not-found", coachesTab);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const { data: before } = await supabase.from("lesson_coaches").select("*").eq("club_id", clubId).eq("id", coachId).is("archived_at", null).maybeSingle();
  if (!before) redirectBack(formData, "coach-not-found", back);

  const fullName = getString(formData, "fullName");
  if (!before.member_id && !fullName) redirectBack(formData, "coach-missing", back);
  if (anyCorruptedText([fullName, getString(formData, "nickname"), getString(formData, "bio")])) redirectBack(formData, "text-corrupted", back);
  const payload = {
    ...(before.member_id ? {} : { full_name: fullName, phone: getString(formData, "phone").replace(/[^\d+]/g, "") || null }),
    bio: getString(formData, "bio") || null,
    nickname: getString(formData, "nickname") || null,
    status: getString(formData, "status") === "inactive" ? "inactive" : "active",
    updated_by: userId,
  };
  const { error } = await supabase.from("lesson_coaches").update(payload).eq("club_id", clubId).eq("id", coachId);
  if (error) {
    logDbError("lesson_coaches.update", error);
    redirectBack(formData, failureStatus("coach-save-failed", error), back);
  }
  await recordAudit(supabase, { action: "lesson_coach.updated", actorUserId: userId, after: payload, before, clubId, entityId: coachId, entityType: "lesson_coaches", metadata: { source: "admin.lessons" } });
  const problem = await saveCoachCode(supabase, { clubId, coachId, formData, saved: { no: before.code_no ?? null, typeId: before.type_id ?? null }, userId });
  if (problem) redirectBack(formData, `coach-saved-code:${problem}`, back);
  redirectBack(formData, "coach-saved", coachRow(coachId));
}

// ---------- instructor code format ----------

export async function saveCoachCodePrefix(formData: FormData) {
  const prefix = parseCodePrefix(getString(formData, "prefix"));
  if (!prefix) redirectBack(formData, "coach-prefix-invalid", codeFormat);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const { data: before } = await supabase.from("lesson_coach_code_settings").select("prefix").eq("club_id", clubId).maybeSingle();
  const { error } = await supabase
    .from("lesson_coach_code_settings")
    .upsert({ club_id: clubId, prefix, updated_at: new Date().toISOString(), updated_by: userId }, { onConflict: "club_id" });
  if (error) {
    logDbError("lesson_coach_code_settings.save", error);
    redirectBack(formData, failureStatus("coach-format-failed", error), codeFormat);
  }
  await recordAudit(supabase, { action: "lesson_coach_code.prefix_updated", actorUserId: userId, after: { prefix }, before, clubId, entityId: clubId, entityType: "lesson_coach_code_settings", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "coach-prefix-saved", codeFormat);
}

/** Adds an instructor type, or changes the letters and name of one. */
export async function saveCoachType(formData: FormData) {
  const typeId = getId(formData, "typeId");
  const code = parseTypeLetters(getString(formData, "code"));
  const name = parseTypeName(getString(formData, "name"));
  if (!code) redirectBack(formData, "coach-type-letters-invalid", codeFormat);
  if (!name) redirectBack(formData, "coach-type-name-invalid", codeFormat);
  if (anyCorruptedText([name])) redirectBack(formData, "text-corrupted", codeFormat);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const fail = (error: { code?: string | null; message?: string | null }): never => {
    logDbError("lesson_coach_types.save", error);
    redirectBack(formData, classifyDbError(error) === "duplicate" ? "coach-type-taken" : failureStatus("coach-format-failed", error), codeFormat);
  };

  if (typeId) {
    const { data: before } = await supabase.from("lesson_coach_types").select("code, name").eq("club_id", clubId).eq("id", typeId).maybeSingle();
    if (!before) redirectBack(formData, "coach-type-not-found", codeFormat);
    const { error } = await supabase.from("lesson_coach_types").update({ code, name, updated_at: new Date().toISOString() }).eq("club_id", clubId).eq("id", typeId);
    if (error) fail(error);
    await recordAudit(supabase, { action: "lesson_coach_type.updated", actorUserId: userId, after: { code, name }, before, clubId, entityId: typeId, entityType: "lesson_coach_types", metadata: { source: "admin.lessons" } });
    redirectBack(formData, "coach-type-saved", codeFormat);
  }

  const { data: created, error } = await supabase.from("lesson_coach_types").insert({ club_id: clubId, code, name }).select("id").maybeSingle();
  if (error) fail(error);
  await recordAudit(supabase, { action: "lesson_coach_type.created", actorUserId: userId, after: { code, name }, clubId, entityId: created?.id, entityType: "lesson_coach_types", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "coach-type-created", codeFormat);
}

/** The database refuses to delete a type an instructor still has (archived ones count). */
export async function deleteCoachType(formData: FormData) {
  const typeId = getId(formData, "typeId");
  if (!typeId) redirectBack(formData, "coach-type-not-found", codeFormat);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const { data: gone, error } = await supabase.from("lesson_coach_types").delete().eq("club_id", clubId).eq("id", typeId).select("code, name").maybeSingle();
  if (error) {
    logDbError("lesson_coach_types.delete", error);
    redirectBack(formData, classifyDbError(error) === "constraint" ? "coach-type-in-use" : failureStatus("coach-format-failed", error), codeFormat);
  }
  if (!gone) redirectBack(formData, "coach-type-not-found", codeFormat);
  await recordAudit(supabase, { action: "lesson_coach_type.deleted", actorUserId: userId, before: gone, clubId, entityId: typeId, entityType: "lesson_coach_types", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "coach-type-deleted", codeFormat);
}

/** Puts away an old instructor row that has no member behind it (rounds keep the name). */
export async function archiveLessonCoach(formData: FormData) {
  const coachId = getId(formData, "coachId");
  if (!coachId) redirectBack(formData, "coach-not-found", coachesTab);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const { data: before } = await supabase.from("lesson_coaches").select("*").eq("club_id", clubId).eq("id", coachId).is("archived_at", null).maybeSingle();
  if (!before) redirectBack(formData, "coach-not-found", coachesTab);
  // A member stops teaching by changing the member type, which also takes the role away.
  if (before.member_id) redirectBack(formData, "coach-is-member", `${coachesTab}#coach-${coachId}`);

  const { error } = await supabase
    .from("lesson_coaches")
    .update({ archived_at: new Date().toISOString(), status: "inactive", updated_by: userId, user_id: null })
    .eq("club_id", clubId)
    .eq("id", coachId);
  if (error) {
    logDbError("lesson_coaches.archive", error);
    redirectBack(formData, failureStatus("coach-save-failed", error), coachesTab);
  }
  await recordAudit(supabase, { action: "lesson_coach.archived", actorUserId: userId, before, clubId, entityId: coachId, entityType: "lesson_coaches", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "coach-archived", `${coachesTab}#coaches`);
}

// ---------- venues ----------

export async function saveLessonVenue(formData: FormData) {
  const venueId = getId(formData, "venueId");
  const back = `${coachesTab}#${venueId ? `venue-${venueId}` : "venues"}`;
  const name = getString(formData, "name");
  const bayCount = getNumberOrNull(formData, "bayCount") ?? 1;
  const capacityPerBay = getNumberOrNull(formData, "capacityPerBay") ?? 1;
  if (!name) redirectBack(formData, "venue-missing", back);
  if (!intIn(bayCount, 1, 500) || !intIn(capacityPerBay, 1, 100)) redirectBack(formData, "venue-numbers-invalid", back);
  if (anyCorruptedText([name, getString(formData, "address"), getString(formData, "note")])) redirectBack(formData, "text-corrupted", back);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const payload = {
    address: getString(formData, "address") || null,
    bay_count: bayCount,
    capacity_per_bay: capacityPerBay,
    name,
    note: getString(formData, "note") || null,
    status: getString(formData, "status") === "inactive" ? "inactive" : "active",
    updated_by: userId,
  };

  if (venueId) {
    const { data: before } = await supabase.from("lesson_venues").select("*").eq("club_id", clubId).eq("id", venueId).is("archived_at", null).maybeSingle();
    if (!before) redirectBack(formData, "venue-not-found", back);
    const { error } = await supabase.from("lesson_venues").update(payload).eq("club_id", clubId).eq("id", venueId);
    if (error) {
      logDbError("lesson_venues.update", error);
      redirectBack(formData, failureStatus("venue-save-failed", error), back);
    }
    await recordAudit(supabase, { action: "lesson_venue.updated", actorUserId: userId, after: payload, before, clubId, entityId: venueId, entityType: "lesson_venues", metadata: { source: "admin.lessons" } });
    redirectBack(formData, "venue-saved", venueRow(venueId));
  }

  const { data: created, error } = await supabase
    .from("lesson_venues")
    .insert({ ...payload, club_id: clubId, created_by: userId })
    .select("id")
    .single();
  if (error || !created) {
    logDbError("lesson_venues.create", error);
    redirectBack(formData, failureStatus("venue-save-failed", error), back);
  }
  await recordAudit(supabase, { action: "lesson_venue.created", actorUserId: userId, after: payload, clubId, entityId: created.id, entityType: "lesson_venues", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "venue-created", venueRow(created.id));
}

export async function archiveLessonVenue(formData: FormData) {
  const venueId = getId(formData, "venueId");
  if (!venueId) redirectBack(formData, "venue-not-found", coachesTab);

  const { clubId, supabase, userId } = await requireLessonAdminClub();
  const { data: before } = await supabase.from("lesson_venues").select("*").eq("club_id", clubId).eq("id", venueId).is("archived_at", null).maybeSingle();
  if (!before) redirectBack(formData, "venue-not-found", coachesTab);
  const { error } = await supabase
    .from("lesson_venues")
    .update({ archived_at: new Date().toISOString(), status: "inactive", updated_by: userId })
    .eq("club_id", clubId)
    .eq("id", venueId);
  if (error) {
    logDbError("lesson_venues.archive", error);
    redirectBack(formData, failureStatus("venue-save-failed", error), coachesTab);
  }
  await recordAudit(supabase, { action: "lesson_venue.archived", actorUserId: userId, before, clubId, entityId: venueId, entityType: "lesson_venues", metadata: { source: "admin.lessons" } });
  redirectBack(formData, "venue-archived", `${coachesTab}#venues`);
}
