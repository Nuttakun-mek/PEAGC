"use server";

import { recordAudit } from "@/lib/audit";
import { parseHourlyRate } from "@/lib/lessons/coach-pay";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Staff confirm (or decline) an approved member who asked to become an instructor:
 * public.decide_coach_request checks the caller and changes the member type (set_member_type).
 */
export async function decideCoachRequest(formData: FormData) {
  const memberId = String(formData.get("memberId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const target = "/admin/members";
  const anchor = "#coach-requests";
  if (!UUID.test(memberId) || !["approve", "reject"].includes(decision)) redirect(`${target}?status=missing-required`);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(target)}`);

  const { data, error } = await supabase.rpc("decide_coach_request", { decision, target_member: memberId });
  if (error) {
    logDbError("members.decide_coach_request", error);
    redirect(`${target}?status=${classifyDbError(error) === "schema-outdated" ? "db-outdated" : "coach-failed"}${anchor}`);
  }
  const result = String(data);
  if (result === "approved" || result === "rejected") {
    const { data: member } = await supabase.from("members").select("club_id").eq("id", memberId).maybeSingle();
    await recordAudit(supabase, {
      action: result === "approved" ? "member.coach_approved" : "member.coach_rejected",
      actorUserId: user.id,
      after: { coach_request_status: result },
      clubId: (member?.club_id as string | undefined) ?? null,
      entityId: memberId,
      entityType: "members",
      metadata: { source: "admin.members" },
    });
  }
  redirect(`${target}?status=coach-${result}${anchor}`);
}

/** An instructor's hourly rate (public.set_lesson_coach_rate checks the caller); empty clears it. */
export async function setCoachRate(formData: FormData) {
  const coachId = String(formData.get("coachId") ?? "");
  const memberId = String(formData.get("memberId") ?? "");
  const list = String(formData.get("list") ?? "");
  // Annotated, so TypeScript knows the call does not return.
  const back: (status: string) => never = (status) => {
    const params = new URLSearchParams(list);
    params.set("status", status);
    if (UUID.test(memberId)) params.set("member", memberId);
    redirect(`/admin/members?${params.toString()}${UUID.test(memberId) ? `#member-${memberId}` : ""}`);
  };
  if (!UUID.test(coachId)) back("rate-failed");
  const parsed = parseHourlyRate(String(formData.get("rate") ?? ""));
  if ("error" in parsed) back("rate-invalid");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/admin/members")}`);

  const { error } = await supabase.rpc("set_lesson_coach_rate", { p_coach_id: coachId, p_rate: parsed.rate });
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("members.set_lesson_coach_rate", error);
    back(classifyDbError(error) === "schema-outdated" ? "db-outdated" : /^INVALID_RATE/.test(error.message) ? "rate-invalid" : "rate-failed");
  }
  back(parsed.rate === null ? "rate-cleared" : "rate-saved");
}
