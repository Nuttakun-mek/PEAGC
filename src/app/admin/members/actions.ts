"use server";

import { recordAudit } from "@/lib/audit";
import { bangkokToday } from "@/lib/membership/lifecycle";
import { parseMemberCode } from "@/lib/membership/member-code";
import { saveCoachCode } from "@/lib/lessons/coach-code-save";
import { type MemberType, NO_REPLACEMENT, generalType, memberTypeFailure } from "@/lib/membership/member-type";
import { memberListHref, parseMemberListParams } from "@/lib/membership/member-list";
import { buildMemberReview, directoryMemberFields, isSamePerson } from "@/lib/membership/review";
import { linkReviewedApplicants, loadDirectoryRow } from "@/lib/membership/review-data";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { classifyDbError, failureStatus, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { anyCorruptedText } from "@/lib/text-integrity";
import { isValidHandicap, normalizeEmail, normalizeEmployeeCode, normalizePhone } from "@/lib/validation";

const adminRoles = ["platform_owner", "club_admin", "committee"];

type Client = Awaited<ReturnType<typeof createClient>>;

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function getNumberOrNull(formData: FormData, key: string) {
  const value = getString(formData, key);

  if (!value) {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}

function getDateOrNull(formData: FormData, key: string) {
  const value = getString(formData, key);

  return value || null;
}

/**
 * Member number for a save. A typed code is validated; a blank field keeps the member's
 * current number (editing used to hand out a brand-new number when the field was empty) and
 * only falls back to the next free number when the member has none.
 */
async function resolveMemberCode(
  supabase: Client,
  clubId: string,
  requestedCode: string,
  currentCode?: string | null,
) {
  // "100", "0100" and "PEAGC-0100" all mean PEAGC-0100; a reserved number may be used (the
  // database then removes the reservation).
  const parsed = parseMemberCode(requestedCode);
  if (!parsed.ok) {
    return { code: null, error: "member-code-invalid" } as const;
  }
  if (parsed.code) {
    return { code: parsed.code, error: null } as const;
  }

  if (currentCode) {
    return { code: currentCode, error: null } as const;
  }

  const { data, error } = await supabase.rpc("next_member_code", {
    target_club_id: clubId,
  });

  if (error || typeof data !== "string") {
    logDbError("members.next_member_code", error);
    return { code: null, error: "member-code-generate-failed" } as const;
  }

  return { code: data, error: null } as const;
}

async function loadMemberTypes(supabase: Client, clubId: string) {
  const { data, error } = await supabase
    .from("member_types")
    .select("id, name, is_instructor")
    .eq("club_id", clubId)
    .eq("status", "active")
    .order("created_at", { ascending: true });
  if (error) logDbError("members.types", error);
  return (data ?? []) as MemberType[];
}

/** An instructor is made a general member first (someone takes over the classes), then archived. */
async function isInstructor(supabase: Client, memberId: string) {
  const { data } = await supabase.from("members").select("id, member_types!inner(is_instructor)").eq("id", memberId).eq("member_types.is_instructor", true).maybeSingle();
  return Boolean(data);
}

/**
 * Into or out of "ผู้สอน": the database does all that follows (role, /coach, number, classes ahead).
 * null = done; otherwise a reason for memberTypeProblem.
 */
async function setMemberType(supabase: Client, { clubId, formData, memberId, typeId, userId }: { clubId: string; formData?: FormData; memberId: string; typeId: string; userId: string }) {
  const replacement = formData ? getString(formData, "replacementCoachId") : "";
  const { data, error } = await supabase.rpc("set_member_type", {
    leave_empty: replacement === NO_REPLACEMENT,
    new_type: typeId,
    replacement: replacement && replacement !== NO_REPLACEMENT ? replacement : null,
    target_member: memberId,
  });
  if (error) logDbError("members.set_member_type", error);
  const problem = memberTypeFailure(data, error ? classifyDbError(error) : null);
  if (problem) return problem;
  await recordAudit(supabase, {
    action: "member.type_changed",
    actorUserId: userId,
    after: { member_type_id: typeId, replacement: replacement || null },
    clubId,
    entityId: memberId,
    entityType: "members",
    metadata: { source: "admin.members" },
  });
  return null;
}

function redirectMembers(status: string, memberId?: string, filter?: string, extra?: Record<string, string>): never {
  // The list (search, filters, page) first: the answer's own keys below win over it.
  const params = new URLSearchParams(extra);
  params.set("status", status);

  if (memberId) {
    params.set("member", memberId);
  }
  if (filter) {
    params.set("filter", filter);
  }

  redirect(`/admin/members?${params.toString()}${memberId ? `#member-${memberId}` : ""}`);
}

/** Annotated where used (`const back: MembersRedirect`), so TypeScript knows the call does not return. */
type MembersRedirect = (status: string, memberId?: string, filter?: string, extra?: Record<string, string>) => never;

/**
 * redirectMembers that keeps the list the form came from (its hidden `list` field: search,
 * filters, page), so "รายชื่อสมาชิก" on the edit view goes back to the same list after a save.
 */
function keepingList(formData: FormData): MembersRedirect {
  const filters = parseMemberListParams(Object.fromEntries(new URLSearchParams(getString(formData, "list"))));
  const list = Object.fromEntries(new URLSearchParams(memberListHref(filters, { page: filters.page })));
  return (status, memberId, filter, extra) => redirectMembers(status, memberId, filter, { ...list, ...extra });
}

async function requireAdminClub() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/admin/members");
  }

  const { data: role, error } = await supabase
    .from("user_roles")
    .select("club_id, role_key")
    .eq("user_id", user.id)
    .in("role_key", adminRoles)
    .limit(1)
    .maybeSingle();

  if (error || !role) {
    redirect("/member?status=admin-required");
  }

  return { clubId: role.club_id as string, supabase, userId: user.id };
}

/** Form values → row, or the `?status=` key of the first invalid field. */
function getMemberPayload(formData: FormData, clubId: string, userId: string) {
  const fullName = getString(formData, "fullName");

  if (!fullName) {
    return { error: "missing-required", payload: null } as const;
  }

  const phone = normalizePhone(getString(formData, "phone"));
  if (!phone.ok) {
    return { error: "phone-invalid", payload: null } as const;
  }
  const email = normalizeEmail(getString(formData, "email"));
  if (!email.ok) {
    return { error: "email-invalid", payload: null } as const;
  }
  const handicap = getNumberOrNull(formData, "handicap");
  if (getString(formData, "handicap") && handicap === null) {
    return { error: "handicap-invalid", payload: null } as const;
  }
  if (!isValidHandicap(handicap)) {
    return { error: "handicap-invalid", payload: null } as const;
  }

  return { error: null, payload: {
    club_id: clubId,
    affiliation: getString(formData, "affiliation") || null,
    department: getString(formData, "department") || null,
    email: email.value,
    employee_code: normalizeEmployeeCode(getString(formData, "employeeCode")) || null,
    full_name: fullName,
    handicap,
    joined_at: getDateOrNull(formData, "joinedAt"),
    line_id: getString(formData, "lineId") || null,
    member_code: null as string | null,
    member_type_id: getString(formData, "memberTypeId") || null,
    nickname: getString(formData, "nickname") || null,
    note: getString(formData, "note") || null,
    organization: getString(formData, "organization") || null,
    phone: phone.value,
    skill_level: getString(formData, "skillLevel") || null,
    status: getString(formData, "status") || "active",
    updated_by: userId,
  } };
}

type MemberPayload = NonNullable<ReturnType<typeof getMemberPayload>["payload"]>;

/**
 * The other member (not archived) already holding this employee code. One employee is one
 * member; the database enforces the same rule with a unique index.
 */
async function findEmployeeCodeOwner(supabase: Client, clubId: string, employeeCode: string | null, exceptMemberId?: string) {
  if (!employeeCode) {
    return null;
  }

  let query = supabase
    .from("members")
    .select("id, member_code, full_name")
    .eq("club_id", clubId)
    // Case-insensitive exact match (older rows may be lower case); escape LIKE wildcards.
    .ilike("employee_code", employeeCode.replace(/[\\%_]/g, (char) => `\\${char}`))
    .is("archived_at", null)
    .limit(1);
  if (exceptMemberId) {
    query = query.neq("id", exceptMemberId);
  }
  const { data, error } = await query.maybeSingle();

  if (error) {
    logDbError("members.employee_code_owner", error);
  }

  return data ?? null;
}

function ownerRef(owner: { full_name: string | null; member_code: string | null }) {
  return [owner.member_code, owner.full_name].filter(Boolean).join(" ");
}

/** 23505 from either unique rule on members → the matching message. */
function uniqueViolationStatus(error: { code?: string; message?: string } | null, fallback: string) {
  if (error?.code !== "23505") return null;
  return error.message?.includes("employee_code") ? "employee-code-taken" : fallback;
}

function hasCorruptedMemberText(payload: MemberPayload) {
  return anyCorruptedText([
    payload.full_name,
    payload.nickname,
    payload.department,
    payload.affiliation,
    payload.organization,
    payload.note,
  ]);
}

/** Status "archived" in the form means the same as the archive button: hide the member. */
function archiveFields(status: string, previousArchivedAt: string | null | undefined) {
  return { archived_at: status === "archived" ? (previousArchivedAt ?? new Date().toISOString()) : null };
}

export async function createMember(formData: FormData) {
  const back: MembersRedirect = keepingList(formData);
  const { clubId, supabase, userId } = await requireAdminClub();
  const parsed = getMemberPayload(formData, clubId, userId);

  if (!parsed.payload) {
    back(parsed.error);
  }
  const { payload } = parsed;
  if (hasCorruptedMemberText(payload)) {
    back("text-corrupted");
  }

  if (payload.status !== "archived") {
    const owner = await findEmployeeCodeOwner(supabase, clubId, payload.employee_code);
    if (owner) {
      back("employee-code-taken", owner.id, undefined, { ref: ownerRef(owner) });
    }
  }

  const memberCode = await resolveMemberCode(supabase, clubId, getString(formData, "memberCode"));

  if (memberCode.error || !memberCode.code) {
    back(memberCode.error ?? "member-code-generate-failed");
  }

  payload.member_code = memberCode.code;
  // An instructor needs a login, which a member added here does not have yet.
  payload.member_type_id = generalType(await loadMemberTypes(supabase, clubId))?.id ?? null;

  const { data: member, error } = await supabase
    .from("members")
    .insert({
      ...payload,
      ...archiveFields(payload.status, null),
      created_by: userId,
    })
    .select("id")
    .single();

  if (error || !member) {
    logDbError("members.create", error);
    back(uniqueViolationStatus(error, "member-code-taken") ?? failureStatus("create-failed", error));
  }

  await supabase.from("audit_logs").insert({
    action: "member.created",
    actor_user_id: userId,
    after_data: payload,
    club_id: clubId,
    entity_id: member.id,
    entity_type: "members",
    metadata: { source: "admin.members" },
  });

  back("created", member.id);
}

export async function updateMember(formData: FormData) {
  const back: MembersRedirect = keepingList(formData);
  const memberId = getString(formData, "memberId");

  if (!memberId) {
    back("missing-required");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const parsed = getMemberPayload(formData, clubId, userId);

  if (!parsed.payload) {
    back(parsed.error, memberId);
  }
  const { payload } = parsed;
  if (hasCorruptedMemberText(payload)) {
    back("text-corrupted", memberId);
  }

  const { data: before } = await supabase
    .from("members")
    .select("*")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();

  if (!before) {
    back("update-not-found", memberId);
  }

  if (payload.status !== "archived") {
    const owner = await findEmployeeCodeOwner(supabase, clubId, payload.employee_code, memberId);
    if (owner) {
      back("employee-code-taken", memberId, undefined, { ref: ownerRef(owner) });
    }
  }

  const memberCode = await resolveMemberCode(supabase, clubId, getString(formData, "memberCode"), before.member_code);

  if (memberCode.error || !memberCode.code) {
    back(memberCode.error ?? "member-code-generate-failed", memberId);
  }

  payload.member_code = memberCode.code;
  const types = await loadMemberTypes(supabase, clubId);
  const isTeacher = (id: string | null) => Boolean(types.find((type) => type.id === id)?.is_instructor);
  const wantedType = payload.member_type_id ?? before.member_type_id ?? generalType(types)?.id ?? null;
  const typeCrosses = Boolean(wantedType) && isTeacher(wantedType) !== isTeacher(before.member_type_id);
  if (isTeacher(before.member_type_id) && payload.status === "archived") {
    back("instructor-archive-blocked", memberId);
  }
  payload.member_type_id = typeCrosses ? before.member_type_id : wantedType;

  const { data: saved, error } = await supabase
    .from("members")
    .update({ ...payload, ...archiveFields(payload.status, before.archived_at) })
    .eq("club_id", clubId)
    .eq("id", memberId)
    .select("id")
    .maybeSingle();

  if (error) {
    logDbError("members.update", error);
    back(uniqueViolationStatus(error, "member-code-taken") ?? failureStatus("update-failed", error), memberId);
  }
  if (!saved) {
    back("update-not-found", memberId);
  }

  await supabase.from("audit_logs").insert({
    action: "member.updated",
    actor_user_id: userId,
    after_data: payload,
    before_data: before,
    club_id: clubId,
    entity_id: memberId,
    entity_type: "members",
    metadata: { source: "admin.members" },
  });

  if (typeCrosses && wantedType) {
    const problem = await setMemberType(supabase, { clubId, formData, memberId, typeId: wantedType, userId });
    if (problem) back("type-failed", memberId, undefined, { ref: problem });
    // The number changed with the type: say which one it is now.
    const { data: now } = await supabase.from("members").select("member_code").eq("club_id", clubId).eq("id", memberId).maybeSingle();
    back("updated", memberId, undefined, now?.member_code ? { ref: String(now.member_code) } : undefined);
  }

  // An instructor's number is their instructor code: saved on the instructor, the database then
  // gives the member the same one (migration 20261222150000).
  if (before.user_id && formData.has("coachTypeId")) {
    const { data: coach } = await supabase.from("lesson_coaches").select("id, type_id, code_no").eq("club_id", clubId).eq("user_id", before.user_id).is("archived_at", null).order("created_at").limit(1).maybeSingle();
    const problem = coach
      ? await saveCoachCode(supabase, { clubId, coachId: coach.id, formData, saved: { no: coach.code_no, typeId: coach.type_id }, source: "admin.members", userId })
      : "not-found";
    if (problem) back("coach-code-failed", memberId, undefined, { ref: problem });
  }

  back("updated", memberId, payload.status === "archived" ? "archived" : undefined);
}

/**
 * After the review card: the same list (search, filters, page) with the review queue open.
 * Approved → the next applicant (`next` from the card, else the first still waiting); refused →
 * the same applicant again, so it can be put right. `row` marks the member just reviewed. An
 * approved member leaves the รอตรวจ list, so there the list goes back to its first page.
 */
function backToReview(formData: FormData, memberId: string, status: string, extra: Record<string, string> = {}): never {
  const filters = parseMemberListParams(Object.fromEntries(new URLSearchParams(getString(formData, "list"))));
  const approved = status.startsWith("approved");
  // Approved, turned down or sent back: this applicant is done for now, the queue moves on.
  const moves = approved || status === "review-rejected" || status === "review-returned";
  const next = getString(formData, "next");
  const review = moves ? (/^[0-9a-f-]{36}$/i.test(next) && next !== memberId ? next : "next") : memberId;
  const leavesList = (approved || status === "review-rejected") && (filters.lifecycle === "pending" || filters.reason !== "all");
  const query = memberListHref(filters, { page: leavesList ? 1 : filters.page }, { review, row: memberId, status, ...extra });
  redirect(`/admin/members${query}#review-queue`);
}

/** Classes that came with the lesson applications now linked to this member. */
async function linkedSessionCount(supabase: Client, clubId: string, memberId: string) {
  const { data } = await supabase.from("lesson_applicant_links").select("applicant").eq("club_id", clubId).eq("member_id", memberId).eq("status", "linked");
  return ((data ?? []) as { applicant: { session_count?: number | null } | null }[]).reduce((sum, link) => sum + (Number(link.applicant?.session_count) || 0), 0);
}

export async function approveMember(formData: FormData) {
  const memberId = getString(formData, "memberId");

  if (!memberId) {
    redirectMembers("missing-required");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: before } = await supabase
    .from("members")
    .select("*")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();

  if (!before) {
    backToReview(formData, memberId, "update-not-found");
  }
  // Opened twice, or another officer was faster: do not approve (and notify) a second time.
  if (before.status !== "pending_verification" || before.archived_at) {
    backToReview(formData, memberId, "approve-closed");
  }

  const approveOwner = await findEmployeeCodeOwner(supabase, clubId, before.employee_code, memberId);
  if (approveOwner) {
    backToReview(formData, memberId, "employee-code-taken", { ref: ownerRef(approveOwner) });
  }

  const memberCode = await resolveMemberCode(supabase, clubId, getString(formData, "memberCode"), before.member_code);

  if (memberCode.error || !memberCode.code) {
    backToReview(formData, memberId, memberCode.error ?? "member-code-generate-failed");
  }

  // The directory row staff ticked on the review card, if it is still the one for this code.
  const directoryId = getString(formData, "directoryId");
  const directory = directoryId ? await loadDirectoryRow(supabase, clubId, before.employee_code) : null;
  if (directoryId && directory?.id !== directoryId) {
    backToReview(formData, memberId, "approve-changed");
  }
  const now = new Date().toISOString();
  const types = await loadMemberTypes(supabase, clubId);
  const chosenType = types.find((type) => type.id === getString(formData, "memberTypeId")) ?? null;
  const update = {
    ...(directory ? directoryMemberFields(directory, before, now) : {}),
    joined_at: before.joined_at ?? bangkokToday(),
    member_code: memberCode.code,
    member_type_id: before.member_type_id ?? generalType(types)?.id ?? null,
    status: "active",
    updated_by: userId,
    verification_note: getString(formData, "verificationNote") || null,
    verified_at: now,
    verified_by: userId,
  };
  const { data: saved, error } = await supabase
    .from("members")
    .update(update)
    .eq("club_id", clubId)
    .eq("id", memberId)
    .eq("status", "pending_verification")
    .select("id")
    .maybeSingle();

  if (error) {
    logDbError("members.approve", error);
    backToReview(formData, memberId, uniqueViolationStatus(error, "member-code-taken") ?? failureStatus("approve-failed", error));
  }
  if (!saved) {
    backToReview(formData, memberId, "approve-closed");
  }

  await supabase.from("audit_logs").insert({
    action: "member.approved",
    actor_user_id: userId,
    after_data: update,
    before_data: before,
    club_id: clubId,
    entity_id: memberId,
    entity_type: "members",
    metadata: { source: "admin.members" },
  });

  if (before.email) {
    await supabase.from("member_notifications").insert({
      body: `เรียน ${before.full_name} บัญชีสมาชิก PEAGC ของคุณได้รับการอนุมัติแล้ว สามารถเข้าสู่ระบบเพื่อจองเรียน สมัครกิจกรรม และดูข้อมูลสมาชิกได้`,
      channel: "email",
      club_id: clubId,
      created_by: userId,
      member_id: memberId,
      metadata: { source: "admin.members", trigger: "member.approved" },
      notification_type: "member_approved",
      recipient: before.email,
      status: "queued",
      subject: "PEAGC อนุมัติสมาชิกเรียบร้อยแล้ว",
      updated_by: userId,
    });
  }

  // Link the lesson applications staff ticked as the same person (never blocks the approval).
  const confirmed = new Set(formData.getAll("bookingIds").map(String));
  const linked = await linkReviewedApplicants({ actorUserId: userId, clubId, memberId, pick: (link) => confirmed.has(link.booking_id), supabase });

  const sessions = linked ? await linkedSessionCount(supabase, clubId, memberId) : 0;

  // "ผู้สอน" on the card opens /coach and gives the instructor number; "สมาชิกทั่วไป" closes the
  // request of someone who asked to teach.
  let code = memberCode.code;
  const taught = Boolean(types.find((type) => type.id === before.member_type_id)?.is_instructor);
  if (chosenType && (chosenType.is_instructor || taught || before.coach_request_status === "requested")) {
    const problem = await setMemberType(supabase, { clubId, memberId, typeId: chosenType.id, userId });
    if (problem) backToReview(formData, memberId, "approved-type-failed", { ref: problem });
    const { data: numbered } = await supabase.from("members").select("member_code").eq("id", memberId).maybeSingle();
    code = numbered?.member_code ?? code;
  }

  backToReview(formData, memberId, "approved", { code, linked: String(linked), sessions: String(sessions), ...(chosenType?.is_instructor ? { teaches: "1" } : {}) });
}

/** Longest reason staff may give an applicant (the column allows 300 characters). */
const APPLICANT_MESSAGE_MAX = 300;

/**
 * From the review card: send the application back for changes ("return": it keeps waiting and the
 * applicant sees what to fix) or turn it down ("reject": archived, the applicant sees why). Both
 * need a reason, which is what the applicant reads.
 */
export async function declineApplicant(formData: FormData) {
  const memberId = getString(formData, "memberId");
  const decision = getString(formData, "decision");
  const reason = getString(formData, "reason").replace(/\s+/g, " ").trim();

  if (!memberId || (decision !== "return" && decision !== "reject")) {
    redirectMembers("missing-required");
  }
  if (!reason) {
    backToReview(formData, memberId, "review-reason-required");
  }
  if (reason.length > APPLICANT_MESSAGE_MAX) {
    backToReview(formData, memberId, "review-reason-long");
  }
  if (anyCorruptedText([reason])) {
    backToReview(formData, memberId, "text-corrupted");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: before } = await supabase
    .from("members")
    .select("id, status, archived_at, status_reason, full_name, email, applicant_message, review_returned_at, resubmitted_at")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();

  if (!before) {
    backToReview(formData, memberId, "update-not-found");
  }
  // Another officer was faster, or it was opened twice.
  if (before.status !== "pending_verification" || before.archived_at) {
    backToReview(formData, memberId, "approve-closed");
  }

  const now = new Date().toISOString();
  const update =
    decision === "return"
      ? { applicant_message: reason, resubmitted_at: null, review_returned_at: now, updated_by: userId }
      : {
          applicant_message: reason,
          archived_at: now,
          review_returned_at: null,
          status: "archived",
          status_reason: "application_rejected",
          updated_by: userId,
        };
  const { data: saved, error } = await supabase
    .from("members")
    .update(update)
    .eq("club_id", clubId)
    .eq("id", memberId)
    .eq("status", "pending_verification")
    .is("archived_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    logDbError(`members.${decision}`, error);
    backToReview(formData, memberId, failureStatus("review-decline-failed", error));
  }
  if (!saved) {
    backToReview(formData, memberId, "approve-closed");
  }

  await supabase.from("audit_logs").insert({
    action: decision === "return" ? "member.returned" : "member.rejected",
    actor_user_id: userId,
    after_data: update,
    before_data: before,
    club_id: clubId,
    entity_id: memberId,
    entity_type: "members",
    metadata: { source: "admin.members" },
  });

  // Kept for when e-mail is switched on, like the approval notice; the applicant also sees it on sign-in.
  if (before.email) {
    await supabase.from("member_notifications").insert({
      body:
        decision === "return"
          ? `เรียน ${before.full_name} เจ้าหน้าที่ขอให้แก้ไขใบสมัครสมาชิก PEAGC: ${reason} กรุณาเข้าสู่ระบบ แก้ข้อมูล แล้วกดบันทึกเพื่อส่งตรวจอีกครั้ง`
          : `เรียน ${before.full_name} ใบสมัครสมาชิก PEAGC ของคุณไม่ผ่านการอนุมัติ เหตุผล: ${reason} หากข้อมูลไม่ถูกต้อง กรุณาติดต่อเจ้าหน้าที่ชมรม`,
      channel: "email",
      club_id: clubId,
      created_by: userId,
      member_id: memberId,
      metadata: { source: "admin.members", trigger: decision === "return" ? "member.returned" : "member.rejected" },
      notification_type: decision === "return" ? "member_returned" : "member_rejected",
      recipient: before.email,
      status: "queued",
      subject: decision === "return" ? "PEAGC ขอให้แก้ไขใบสมัครสมาชิก" : "PEAGC ผลการพิจารณาใบสมัครสมาชิก",
      updated_by: userId,
    });
  }

  backToReview(formData, memberId, decision === "return" ? "review-returned" : "review-rejected");
}

const openRegistrationStatuses = ["registered", "pending_review", "pending_payment", "payment_review", "paid", "waitlist"];

/**
 * Soft-delete: the member disappears from lists, pickers and reports but the row, its number
 * and its history stay for the audit trail. Refused while the member still holds an upcoming
 * lesson seat or event registration, which would otherwise be orphaned.
 */
export async function archiveMember(formData: FormData) {
  const back: MembersRedirect = keepingList(formData);
  const memberId = getString(formData, "memberId");

  if (!memberId) {
    back("missing-required");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: before } = await supabase
    .from("members")
    .select("id, status, archived_at, full_name, member_code")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();

  if (!before) {
    back("update-not-found", memberId);
  }
  if (await isInstructor(supabase, memberId)) {
    back("instructor-archive-blocked", memberId);
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const [{ count: lessonCount, error: lessonError }, { count: eventCount, error: eventError }] = await Promise.all([
    supabase
      .from("lesson_bookings")
      .select("id, lesson_slots!inner(lesson_date)", { count: "exact", head: true })
      .eq("member_id", memberId)
      .eq("status", "booked")
      .gte("lesson_slots.lesson_date", today),
    supabase
      .from("event_registrations")
      .select("id, events!inner(event_date)", { count: "exact", head: true })
      .eq("member_id", memberId)
      .in("status", openRegistrationStatuses)
      .gte("events.event_date", today),
  ]);

  if (lessonError || eventError) {
    logDbError("members.archive.check", lessonError ?? eventError);
    back(failureStatus("archive-failed", lessonError ?? eventError), memberId);
  }
  if ((lessonCount ?? 0) > 0 || (eventCount ?? 0) > 0) {
    back("member-archive-blocked", memberId);
  }

  const { data: saved, error } = await supabase
    .from("members")
    .update({ archived_at: new Date().toISOString(), status: "archived", updated_by: userId })
    .eq("club_id", clubId)
    .eq("id", memberId)
    .select("id")
    .maybeSingle();

  if (error || !saved) {
    logDbError("members.archive", error);
    back(failureStatus("archive-failed", error), memberId);
  }

  await supabase.from("audit_logs").insert({
    action: "member.archived",
    actor_user_id: userId,
    before_data: before,
    club_id: clubId,
    entity_id: memberId,
    entity_type: "members",
    metadata: { source: "admin.members" },
  });

  back("member-archived");
}

export async function restoreMember(formData: FormData) {
  const back: MembersRedirect = keepingList(formData);
  const memberId = getString(formData, "memberId");

  if (!memberId) {
    back("missing-required");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: archived } = await supabase
    .from("members")
    .select("employee_code, status_reason")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();
  // A turned-down application goes back to waiting for review, not to an inactive member.
  const reopens = archived?.status_reason === "application_rejected";
  const restoreOwner = await findEmployeeCodeOwner(supabase, clubId, archived?.employee_code ?? null, memberId);
  if (restoreOwner) {
    back("employee-code-taken", memberId, "archived", { ref: ownerRef(restoreOwner) });
  }

  const restored = reopens
    ? { applicant_message: null, archived_at: null, status: "pending_verification", status_reason: null }
    : { archived_at: null, status: "inactive" };
  const { data: saved, error } = await supabase
    .from("members")
    .update({ ...restored, updated_by: userId })
    .eq("club_id", clubId)
    .eq("id", memberId)
    .select("id")
    .maybeSingle();

  if (error?.message?.includes("MEMBER_DATA_ERASED")) {
    back("application-erased", memberId, "archived");
  }
  if (error || !saved) {
    logDbError("members.restore", error);
    back(uniqueViolationStatus(error, "restore-failed") ?? failureStatus("restore-failed", error), memberId, "archived");
  }

  await supabase.from("audit_logs").insert({
    action: reopens ? "member.reopened" : "member.restored",
    actor_user_id: userId,
    after_data: restored,
    club_id: clubId,
    entity_id: memberId,
    entity_type: "members",
    metadata: { source: "admin.members" },
  });

  back(reopens ? "application-reopened" : "member-restored", memberId);
}

// ---------- membership lifecycle (phase 2) ----------

const BULK_APPROVE_LIMIT = 100;

/** Approve every ticked "รอตรวจ" member at once; the member number comes from the trigger. */
export async function bulkApproveMembers(formData: FormData) {
  const ids = [...new Set(formData.getAll("memberIds").map((value) => String(value).trim()).filter(Boolean))].slice(0, BULK_APPROVE_LIMIT);
  if (!ids.length) {
    redirectMembers("bulk-none-selected", undefined, "pending");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: rows, error } = await supabase
    .from("members")
    .select("*")
    .eq("club_id", clubId)
    .eq("status", "pending_verification")
    .is("archived_at", null)
    .in("id", ids);
  if (error) {
    logDbError("members.bulk_approve.load", error);
    redirectMembers(failureStatus("approve-failed", error), undefined, "pending");
  }

  const typeId = generalType(await loadMemberTypes(supabase, clubId))?.id ?? null;
  const verifiedAt = new Date().toISOString();
  let approved = 0;
  let skipped = ids.length - (rows ?? []).length;

  for (const before of rows ?? []) {
    // Who wants to teach is approved on their own card, where staff see the type.
    if (before.coach_request_status === "requested" || (await findEmployeeCodeOwner(supabase, clubId, before.employee_code, before.id))) {
      skipped += 1;
      continue;
    }
    // Same ticks as the review card: the directory only when the code and the name agree.
    const directory = await loadDirectoryRow(supabase, clubId, before.employee_code);
    const review = buildMemberReview({ applicants: [], directory, directoryLoaded: true, member: before });
    const update = {
      ...(directory && review.directory?.preselected ? directoryMemberFields(directory, before, verifiedAt) : {}),
      joined_at: before.joined_at ?? bangkokToday(),
      member_type_id: before.member_type_id ?? typeId,
      status: "active",
      updated_by: userId,
      verification_note: "อนุมัติพร้อมกันจากรายชื่อสมาชิก",
      verified_at: verifiedAt,
      verified_by: userId,
    };
    const { data: saved, error: saveError } = await supabase
      .from("members")
      .update(update)
      .eq("club_id", clubId)
      .eq("id", before.id)
      .eq("status", "pending_verification")
      .select("id, member_code")
      .maybeSingle();
    if (saveError || !saved) {
      logDbError("members.bulk_approve", saveError);
      skipped += 1;
      continue;
    }
    approved += 1;
    await recordAudit(supabase, {
      action: "member.approved",
      actorUserId: userId,
      after: { ...update, member_code: saved.member_code },
      before,
      clubId,
      entityId: before.id,
      entityType: "members",
      metadata: { bulk: true, source: "admin.members" },
    });
    await supabase.from("member_notifications").insert({
      body: `บัญชีสมาชิกของคุณได้รับการอนุมัติแล้ว เลขสมาชิก ${saved.member_code ?? ""} จองเรียนและสมัครกิจกรรมได้เลย`.trim(),
      channel: before.email ? "email" : "system",
      club_id: clubId,
      created_by: userId,
      member_id: before.id,
      metadata: { source: "admin.members", trigger: "member.approved", bulk: true },
      notification_type: "member_approved",
      recipient: before.email ?? null,
      status: "queued",
      subject: "อนุมัติสมาชิกเรียบร้อยแล้ว",
      updated_by: userId,
    });
    await linkReviewedApplicants({ actorUserId: userId, clubId, memberId: before.id, pick: (link) => isSamePerson(link.checks), supabase });
  }

  redirectMembers(approved ? "bulk-approved" : "bulk-approve-failed", undefined, "pending", {
    approved: String(approved),
    skipped: String(skipped),
  });
}

const lifecycleTargets: Record<string, { action: string; status: string }> = {
  resign: { action: "member.resigned", status: "resigned" },
  resume: { action: "member.resumed", status: "active" },
  suspend: { action: "member.suspended", status: "suspended" },
};

/** ระงับ / คืนสิทธิ์ / พ้นสภาพ with a reason (stored on the member and in audit_logs). */
export async function changeMemberLifecycle(formData: FormData) {
  const back: MembersRedirect = keepingList(formData);
  const memberId = getString(formData, "memberId");
  const change = lifecycleTargets[getString(formData, "change")];
  const reason = getString(formData, "reason").slice(0, 300);
  if (!memberId || !change) {
    back("missing-required", memberId || undefined);
  }
  if (!reason) {
    back("lifecycle-needs-reason", memberId);
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: before } = await supabase
    .from("members")
    .select("id, status, status_reason, membership_expires_at, archived_at, full_name")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();
  if (!before || before.archived_at) {
    back("update-not-found", memberId);
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  // Resuming a member whose year has run out lands on "หมดอายุ" until they renew.
  const status =
    change.status === "active" && before.membership_expires_at && before.membership_expires_at < today ? "expired" : change.status;
  const update = { status, status_reason: change.status === "active" ? null : reason, updated_by: userId };
  const { data: saved, error } = await supabase
    .from("members")
    .update(update)
    .eq("club_id", clubId)
    .eq("id", memberId)
    .select("id")
    .maybeSingle();
  if (error || !saved) {
    logDbError("members.lifecycle", error);
    // The old status check (before the migration) rejects the new values.
    back(error?.code === "23514" ? "db-outdated" : failureStatus("update-failed", error), memberId);
  }

  await recordAudit(supabase, {
    action: change.action,
    actorUserId: userId,
    after: update,
    before: { status: before.status, status_reason: before.status_reason },
    clubId,
    entityId: memberId,
    entityType: "members",
    metadata: { reason, source: "admin.members" },
  });

  back(`lifecycle-${getString(formData, "change")}`, memberId);
}

/** Set the membership end date by hand (e.g. fee paid in cash), with a reason. */
export async function setMembershipExpiry(formData: FormData) {
  const back: MembersRedirect = keepingList(formData);
  const memberId = getString(formData, "memberId");
  const expiresAt = getString(formData, "membershipExpiresAt");
  const reason = getString(formData, "reason").slice(0, 300);
  if (!memberId) back("missing-required");
  if (expiresAt && !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) back("expiry-invalid", memberId);
  if (!reason) back("lifecycle-needs-reason", memberId);

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: before } = await supabase
    .from("members")
    .select("id, status, membership_expires_at")
    .eq("club_id", clubId)
    .eq("id", memberId)
    .maybeSingle();
  if (!before) back("update-not-found", memberId);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const update: Record<string, unknown> = { membership_expires_at: expiresAt || null, updated_by: userId };
  // A new end date in the future reopens an expired membership.
  if (before.status === "expired" && (!expiresAt || expiresAt >= today)) {
    update.status = "active";
    update.status_reason = null;
  }
  const { error } = await supabase.from("members").update(update).eq("club_id", clubId).eq("id", memberId);
  if (error) {
    logDbError("members.set_expiry", error);
    back(failureStatus("update-failed", error), memberId);
  }
  await recordAudit(supabase, {
    action: "member.expiry_set",
    actorUserId: userId,
    after: update,
    before: { membership_expires_at: before.membership_expires_at, status: before.status },
    clubId,
    entityId: memberId,
    entityType: "members",
    metadata: { reason, source: "admin.members" },
  });
  back("expiry-saved", memberId);
}

/** PDPA deletion request: archive the member (and close the request) or decline with a note. */
export async function resolveDataRequest(formData: FormData) {
  const requestId = getString(formData, "requestId");
  const decision = getString(formData, "decision");
  const note = getString(formData, "note").slice(0, 500) || null;
  if (!requestId || !["archive", "reject"].includes(decision)) {
    redirectMembers("missing-required");
  }

  const { clubId, supabase, userId } = await requireAdminClub();
  const { data: request } = await supabase
    .from("member_data_requests")
    .select("id, member_id, status")
    .eq("club_id", clubId)
    .eq("id", requestId)
    .maybeSingle();
  if (!request || request.status !== "open") {
    redirectMembers("data-request-closed");
  }

  if (decision === "archive") {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
    const [{ count: lessonCount }, { count: eventCount }] = await Promise.all([
      supabase
        .from("lesson_bookings")
        .select("id, lesson_slots!inner(lesson_date)", { count: "exact", head: true })
        .eq("member_id", request.member_id)
        .eq("status", "booked")
        .gte("lesson_slots.lesson_date", today),
      supabase
        .from("event_registrations")
        .select("id, events!inner(event_date)", { count: "exact", head: true })
        .eq("member_id", request.member_id)
        .in("status", openRegistrationStatuses)
        .gte("events.event_date", today),
    ]);
    if ((lessonCount ?? 0) > 0 || (eventCount ?? 0) > 0) {
      redirectMembers("member-archive-blocked", request.member_id);
    }
    if (await isInstructor(supabase, request.member_id)) {
      redirectMembers("instructor-archive-blocked", request.member_id);
    }
    const { error } = await supabase
      .from("members")
      .update({ archived_at: new Date().toISOString(), status: "archived", status_reason: "data_deletion_request", updated_by: userId })
      .eq("club_id", clubId)
      .eq("id", request.member_id);
    if (error) {
      logDbError("members.archive_for_request", error);
      redirectMembers(failureStatus("archive-failed", error), request.member_id);
    }
  }

  const { error: closeError } = await supabase
    .from("member_data_requests")
    .update({
      resolution_note: note,
      resolved_at: new Date().toISOString(),
      resolved_by: userId,
      status: decision === "archive" ? "done" : "rejected",
    })
    .eq("id", requestId)
    .eq("status", "open");
  if (closeError) {
    logDbError("member_data_requests.resolve", closeError);
    redirectMembers(failureStatus("update-failed", closeError));
  }

  await recordAudit(supabase, {
    action: decision === "archive" ? "member.archived_for_data_request" : "member.data_request_rejected",
    actorUserId: userId,
    after: { decision, note },
    clubId,
    entityId: request.member_id,
    entityType: "members",
    metadata: { request_id: requestId, source: "admin.members" },
  });

  redirectMembers(decision === "archive" ? "data-request-archived" : "data-request-rejected");
}

/** Reserves a member number for a special member; automatic numbering skips it until it is used. */
export async function reserveMemberCode(formData: FormData) {
  const parsed = parseMemberCode(getString(formData, "memberCode"));
  if (!parsed.ok || !parsed.code) {
    redirectMembers("member-code-invalid", undefined, undefined, { panel: "reservations" });
  }
  const note = getString(formData, "note").slice(0, 200) || null;
  const { clubId, supabase, userId } = await requireAdminClub();

  const { data, error } = await supabase
    .from("member_code_reservations")
    .insert({ club_id: clubId, created_by: userId, member_code: parsed.code, note })
    .select("id")
    .single();
  if (error) {
    logDbError("member_code_reservations.insert", error);
    // 23505 comes from the unique rule (already reserved) or the guard trigger (a member has it).
    const status =
      error.code === "23505"
        ? error.message?.includes("used by a member")
          ? "member-code-taken"
          : "member-code-already-reserved"
        : failureStatus("member-code-reserve-failed", error);
    redirectMembers(status, undefined, undefined, { panel: "reservations" });
  }

  await recordAudit(supabase, {
    action: "member_code.reserved",
    actorUserId: userId,
    after: { member_code: parsed.code, note },
    clubId,
    entityId: data?.id ?? null,
    entityType: "member_code_reservations",
    metadata: { source: "admin.members" },
  });
  redirectMembers("member-code-reserved", undefined, undefined, { panel: "reservations" });
}

/** Releases a reserved member number so automatic numbering may hand it out again. */
export async function releaseMemberCode(formData: FormData) {
  const reservationId = getString(formData, "reservationId");
  if (!reservationId) {
    redirectMembers("missing-required", undefined, undefined, { panel: "reservations" });
  }
  const { clubId, supabase, userId } = await requireAdminClub();

  const { data: before } = await supabase
    .from("member_code_reservations")
    .select("id, member_code, note")
    .eq("club_id", clubId)
    .eq("id", reservationId)
    .maybeSingle();
  const { error } = await supabase.from("member_code_reservations").delete().eq("club_id", clubId).eq("id", reservationId);
  if (error) {
    logDbError("member_code_reservations.delete", error);
    redirectMembers(failureStatus("member-code-release-failed", error), undefined, undefined, { panel: "reservations" });
  }

  if (before) {
    await recordAudit(supabase, {
      action: "member_code.released",
      actorUserId: userId,
      before,
      clubId,
      entityId: reservationId,
      entityType: "member_code_reservations",
      metadata: { source: "admin.members" },
    });
  }
  redirectMembers("member-code-released", undefined, undefined, { panel: "reservations" });
}
