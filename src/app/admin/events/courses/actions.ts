"use server";

import type { FormAnswer } from "@/components/use-form-answer";
import { requireStaffClub } from "@/lib/auth/staff";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { type HoleField, isTeeColor, teeProblem } from "@/lib/scoring/courses";
import { scoringRoles } from "@/lib/scoring/data";
import { HOLES } from "@/lib/scoring/engine";
import { classifyDbError, failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

import { courseMessages } from "./messages";

const PATH = "/admin/events/courses";

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function numberOrNull(formData: FormData, key: string) {
  const value = str(formData, key);
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function back(status: string, anchor = ""): never {
  redirect(`${PATH}?status=${status}${anchor ? `#${anchor}` : ""}`);
}

async function audit(
  staff: Awaited<ReturnType<typeof requireStaffClub>>,
  action: string,
  entityType: string,
  entityId: string | null,
  data: { after?: unknown; before?: unknown },
) {
  await staff.supabase.from("audit_logs").insert({
    action,
    actor_user_id: staff.userId,
    after_data: data.after ?? null,
    before_data: data.before ?? null,
    club_id: staff.clubId,
    entity_id: entityId,
    entity_type: entityType,
    metadata: { source: "admin.courses" },
  });
}

// ---------- courses ----------

function coursePayload(formData: FormData) {
  return {
    name: str(formData, "name"),
    note: str(formData, "note") || null,
    province: str(formData, "province") || null,
  };
}

export async function createCourse(formData: FormData) {
  const staff = await requireStaffClub(scoringRoles, PATH);
  const payload = coursePayload(formData);
  if (!payload.name) back("missing-name");
  if (anyCorruptedText([payload.name, payload.province, payload.note])) back("text-corrupted");

  const { data, error } = await staff.supabase
    .from("golf_courses")
    .insert({ ...payload, club_id: staff.clubId, created_by: staff.userId, updated_by: staff.userId })
    .select("id")
    .single();
  if (error || !data) {
    logDbError("courses.create", error);
    back(failureStatus("course-failed", error));
  }
  await audit(staff, "golf_course.created", "golf_courses", data.id, { after: payload });
  back("course-created", `course-${data.id}`);
}

export async function updateCourse(formData: FormData) {
  const staff = await requireStaffClub(scoringRoles, PATH);
  const courseId = str(formData, "courseId");
  const payload = coursePayload(formData);
  if (!courseId || !payload.name) back("missing-name", courseId ? `course-${courseId}` : "");
  if (anyCorruptedText([payload.name, payload.province, payload.note])) back("text-corrupted", `course-${courseId}`);

  const { data: before } = await staff.supabase.from("golf_courses").select("name, province, note").eq("id", courseId).eq("club_id", staff.clubId).maybeSingle();
  const { data, error } = await staff.supabase
    .from("golf_courses")
    .update({ ...payload, updated_by: staff.userId })
    .eq("id", courseId)
    .eq("club_id", staff.clubId)
    .select("id");
  if (error || !data?.length) {
    logDbError("courses.update", error);
    back(failureStatus("course-failed", error), `course-${courseId}`);
  }
  await audit(staff, "golf_course.updated", "golf_courses", courseId, { after: payload, before });
  back("course-saved", `course-${courseId}`);
}

export async function archiveCourse(formData: FormData) {
  const staff = await requireStaffClub(scoringRoles, PATH);
  const courseId = str(formData, "courseId");
  const restore = str(formData, "restore") === "1";
  const { data, error } = await staff.supabase
    .from("golf_courses")
    .update({ archived_at: restore ? null : new Date().toISOString(), updated_by: staff.userId })
    .eq("id", courseId)
    .eq("club_id", staff.clubId)
    .select("id");
  if (error || !data?.length) {
    logDbError("courses.archive", error);
    back(failureStatus("course-failed", error));
  }
  await audit(staff, restore ? "golf_course.restored" : "golf_course.archived", "golf_courses", courseId, {});
  back(restore ? "course-restored" : "course-archived");
}

// ---------- tees ----------

const refuse = (status: string, field?: string): FormAnswer => ({ field, message: courseMessages[status] ?? courseMessages["tee-failed"] });

function holeValues(formData: FormData, field: HoleField) {
  return Array.from({ length: HOLES }, (_, i) => numberOrNull(formData, `${field}${i + 1}`));
}

/** Saves a tee, or adds one to the course. A refusal comes back in place, so 18 typed holes are never lost. */
export async function saveTee(_previous: FormAnswer, formData: FormData): Promise<FormAnswer> {
  const staff = await requireStaffClub(scoringRoles, PATH);
  const courseId = str(formData, "courseId");
  const teeId = str(formData, "teeId");
  const color = str(formData, "color");
  const tee = {
    courseRating: numberOrNull(formData, "courseRating"),
    name: str(formData, "name"),
    pars: holeValues(formData, "par"),
    slopeRating: numberOrNull(formData, "slopeRating"),
    strokeIndex: holeValues(formData, "si"),
    yards: holeValues(formData, "yards"),
  };
  const problem = teeProblem(tee);
  if (problem) return problem;
  if (anyCorruptedText([tee.name])) return refuse("text-corrupted", "name");
  const row = {
    color: isTeeColor(color) ? color : null,
    course_rating: tee.courseRating,
    name: tee.name,
    par: tee.pars,
    slope_rating: tee.slopeRating,
    stroke_index: tee.strokeIndex,
    yards: tee.yards.includes(null) ? null : tee.yards,
  };

  const tees = () => staff.supabase.from("golf_course_tees");
  const { data: before } = teeId
    ? await tees().select("name, color, course_rating, slope_rating, par, stroke_index, yards").eq("id", teeId).eq("club_id", staff.clubId).maybeSingle()
    : { data: null };
  const write = teeId
    ? tees().update({ ...row, updated_by: staff.userId }).eq("id", teeId).eq("club_id", staff.clubId)
    : tees().insert({ ...row, club_id: staff.clubId, course_id: courseId, created_by: staff.userId, updated_by: staff.userId });
  const { data, error } = await write.select("id").maybeSingle();
  if (error || !data) {
    logDbError("tees.save", error);
    if (classifyDbError(error) === "duplicate") return refuse("tee-duplicate", "name");
    return refuse(failureStatus("tee-failed", error));
  }
  await audit(staff, teeId ? "golf_course_tee.updated" : "golf_course_tee.created", "golf_course_tees", data.id, { after: row, before });
  back(teeId ? "tee-saved" : "tee-created", `tee-${data.id}`);
}

export async function archiveTee(formData: FormData) {
  const staff = await requireStaffClub(scoringRoles, PATH);
  const teeId = str(formData, "teeId");
  const { data, error } = await staff.supabase
    .from("golf_course_tees")
    .update({ archived_at: new Date().toISOString(), updated_by: staff.userId })
    .eq("id", teeId)
    .eq("club_id", staff.clubId)
    .select("id, course_id");
  if (error || !data?.length) {
    logDbError("tees.archive", error);
    back(failureStatus("tee-failed", error));
  }
  await audit(staff, "golf_course_tee.archived", "golf_course_tees", teeId, {});
  back("tee-archived", `course-${data[0].course_id}`);
}
