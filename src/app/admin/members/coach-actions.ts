"use server";

import { recordAudit } from "@/lib/audit";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Staff confirm (or decline) a member as a teaching pro: public.decide_coach_request checks the
 * caller, links a lesson_coaches row to the member and grants the 'coach' role on the same login.
 */
export async function decideCoachRequest(formData: FormData) {
  const memberId = String(formData.get("memberId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const returnTo = String(formData.get("returnTo") ?? "");
  const target = returnTo === "list" ? "/admin/members" : `/admin/members/${memberId}`;
  const anchor = returnTo === "list" ? "#coach-requests" : "#member-coach";
  if (!UUID.test(memberId) || !["approve", "reject"].includes(decision)) redirect(`/admin/members?status=missing-required`);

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
      metadata: { source: returnTo === "list" ? "admin.members" : "admin.members.detail" },
    });
  }
  redirect(`${target}?status=coach-${result}${anchor}`);
}
