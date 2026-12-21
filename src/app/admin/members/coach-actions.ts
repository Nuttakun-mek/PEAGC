"use server";

import { recordAudit } from "@/lib/audit";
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
