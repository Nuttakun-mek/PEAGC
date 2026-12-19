"use server";

import { recordAudit } from "@/lib/audit";
import { runApplicantMatching } from "@/lib/lessons/applicant-links";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/** Same roles as the rest of the admin members area. */
const staffRoles = ["platform_owner", "club_admin", "committee"];

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireStaff(nextPath: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  const { data: role } = await supabase
    .from("user_roles")
    .select("club_id")
    .eq("user_id", user.id)
    .in("role_key", staffRoles)
    .limit(1)
    .maybeSingle();
  if (!role) {
    redirect("/member?status=admin-required");
  }
  return { clubId: role.club_id as string, supabase, userId: user.id };
}

function backToMember(memberId: string, status: string, extra: Record<string, string> = {}): never {
  const params = new URLSearchParams({ status, ...extra });
  redirect(`/admin/members/${memberId}?${params.toString()}#lesson-applications`);
}

function backToQueue(status: string): never {
  redirect(`/admin/members?${new URLSearchParams({ status }).toString()}#applicant-queue`);
}

/** Result of a link function: its text answer, or the page status for a database error. */
async function callLinkFunction(name: string, args: Record<string, unknown>) {
  const { data, error } = await createAdminClient().rpc(name, args);
  if (error) {
    logDbError(`lessons.${name}`, error);
    return classifyDbError(error) === "schema-outdated" ? "db-outdated" : "applicant-failed";
  }
  return String(data);
}

/** Staff confirm ("link") or turn down ("reject") a suggested match from the queue. */
export async function decideApplicantLink(formData: FormData) {
  const linkId = getString(formData, "linkId");
  const decision = getString(formData, "decision");
  if (!UUID.test(linkId) || !["link", "reject"].includes(decision)) backToQueue("missing-required");
  const { clubId, supabase, userId } = await requireStaff("/admin/members");

  const { data: link } = await supabase.from("lesson_applicant_links").select("id, member_id, booking_id, applicant").eq("club_id", clubId).eq("id", linkId).maybeSingle();
  if (!link) backToQueue("applicant-not-open");

  const result = await callLinkFunction("decide_lesson_applicant_link", { actor: userId, decision, decision_note: null, target_link_id: linkId });
  if (result === "linked" || result === "rejected") {
    await recordAudit(supabase, {
      action: result === "linked" ? "lesson_applicant.linked" : "lesson_applicant.rejected",
      actorUserId: userId,
      after: { booking_id: link.booking_id, method: "staff_confirmed", status: result },
      clubId,
      entityId: link.member_id,
      entityType: "members",
      metadata: { applicant: link.applicant, source: "admin.members.applicant_queue" },
    });
  }
  backToQueue(result === "linked" ? "applicant-linked" : result === "rejected" ? "applicant-rejected" : statusFor(result));
}

/** Staff link an application to this member by hand (member detail page). */
export async function linkApplicant(formData: FormData) {
  const memberId = getString(formData, "memberId");
  const bookingId = getString(formData, "bookingId");
  if (!UUID.test(memberId) || !UUID.test(bookingId)) redirect("/admin/members?status=missing-required");
  const { clubId, supabase, userId } = await requireStaff(`/admin/members/${memberId}`);

  const { data: member } = await supabase.from("members").select("id").eq("club_id", clubId).eq("id", memberId).maybeSingle();
  if (!member) backToMember(memberId, "update-not-found");

  const result = await callLinkFunction("link_lesson_applicant", { actor: userId, link_note: null, target_booking_id: bookingId, target_member_id: memberId });
  if (result === "linked") {
    await recordAudit(supabase, {
      action: "lesson_applicant.linked",
      actorUserId: userId,
      after: { booking_id: bookingId, method: "manual", status: "linked" },
      clubId,
      entityId: memberId,
      entityType: "members",
      metadata: { source: "admin.members.detail" },
    });
  }
  backToMember(memberId, result === "linked" ? "applicant-linked" : statusFor(result));
}

/** Staff remove a link; the entitlement history keeps both the link and its removal. */
export async function unlinkApplicant(formData: FormData) {
  const memberId = getString(formData, "memberId");
  const linkId = getString(formData, "linkId");
  const note = getString(formData, "note").slice(0, 300) || null;
  if (!UUID.test(memberId) || !UUID.test(linkId)) redirect("/admin/members?status=missing-required");
  const { clubId, supabase, userId } = await requireStaff(`/admin/members/${memberId}`);

  const { data: link } = await supabase
    .from("lesson_applicant_links")
    .select("id, booking_id, applicant")
    .eq("club_id", clubId)
    .eq("member_id", memberId)
    .eq("id", linkId)
    .maybeSingle();
  if (!link) backToMember(memberId, "applicant-not-open");

  const result = await callLinkFunction("unlink_lesson_applicant", { actor: userId, target_link_id: linkId, unlink_note: note });
  if (result === "unlinked") {
    await recordAudit(supabase, {
      action: "lesson_applicant.unlinked",
      actorUserId: userId,
      before: { booking_id: link.booking_id, status: "linked" },
      after: { note, status: "unlinked" },
      clubId,
      entityId: memberId,
      entityType: "members",
      metadata: { applicant: link.applicant, source: "admin.members.detail" },
    });
  }
  backToMember(memberId, result === "unlinked" ? "applicant-unlinked" : statusFor(result));
}

/** Runs the automatic matching again for one member (e.g. after their phone was corrected). */
export async function rematchApplicants(formData: FormData) {
  const memberId = getString(formData, "memberId");
  if (!UUID.test(memberId)) redirect("/admin/members?status=missing-required");
  const { clubId, supabase, userId } = await requireStaff(`/admin/members/${memberId}`);

  const { data: member } = await supabase.from("members").select("id").eq("club_id", clubId).eq("id", memberId).maybeSingle();
  if (!member) backToMember(memberId, "update-not-found");

  const counts = await runApplicantMatching(memberId, userId);
  if (!counts) backToMember(memberId, "applicant-failed");
  backToMember(memberId, "applicant-rematched", { linked: String(counts.linked), suggested: String(counts.suggested) });
}

function statusFor(result: string) {
  switch (result) {
    case "already-linked":
      return "applicant-already-linked";
    case "not-open":
    case "not-linked":
    case "not-found":
      return "applicant-not-open";
    case "db-outdated":
      return "db-outdated";
    default:
      return "applicant-failed";
  }
}
