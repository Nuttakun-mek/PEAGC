"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { isHh69Id } from "@/lib/hh69/admin";
import { hh69Session } from "@/lib/hh69/db";
import { hh69NoticeChoice, hh69NoticeFailure, hh69ParseNotice } from "@/lib/hh69/notices";
import { hh69NoticeGroupLabel } from "@/lib/hh69/notices-load";
import { HH69_ADMIN_PATH } from "@/lib/hh69/types";
import { classTimeLabel } from "@/lib/hh69/waits";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

/** Same roles as hh69.is_admin(); hh69.send_notice checks again (and the club of the project). */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** Back to กลุ่มและผู้เรียน of the project, at the notices, with the result (and the notice for its call list). */
function back(cohortId: string, status: string, noticeId?: string): never {
  const params = new URLSearchParams({ tab: "rounds", status });
  if (noticeId) params.set("notice", noticeId);
  redirect(`${HH69_ADMIN_PATH}/${cohortId}?${params.toString()}#notices`);
}

/**
 * ส่งประกาศถึงผู้เรียน: the whole project, one group or the learners of one class. The form carries a
 * request key made when the page was drawn, so a second tap of the same form sends nothing twice.
 */
export async function hh69SendNotice(formData: FormData) {
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) redirect(`${HH69_ADMIN_PATH}?status=cohort-not-found`);
  await requireStaffClub(HH69_ADMIN_ROLES, `${HH69_ADMIN_PATH}/${cohortId}`);

  const parsed = hh69ParseNotice(String(formData.get("subject") ?? ""), String(formData.get("body") ?? ""));
  if ("status" in parsed) back(cohortId, parsed.status);
  if (anyCorruptedText([parsed.subject, parsed.body])) back(cohortId, "text-corrupted");
  const choice = hh69NoticeChoice(getString(formData, "audience"), getString(formData, "roundId"), getString(formData, "sessionId"));
  const requestKey = getString(formData, "requestKey");
  if (!choice || !isHh69Id(requestKey)) back(cohortId, "notice-audience-missing");
  if ((choice.audience === "group" && !isHh69Id(choice.roundId)) || (choice.audience === "class" && !isHh69Id(choice.sessionId))) back(cohortId, "notice-audience-missing");

  const db = await hh69Session();
  // Who it went to, in words, as it stays on the list of sent notices.
  let label = "ทั้งโครงการ";
  if (choice.audience === "group") {
    const { data } = await db.from("rounds").select("coach, starts_at, ends_at, weekdays").eq("id", choice.roundId).eq("cohort_id", cohortId).maybeSingle();
    if (!data) back(cohortId, "notice-audience-missing");
    label = hh69NoticeGroupLabel(data as { coach: string; ends_at: string; starts_at: string; weekdays: number[] });
  } else if (choice.audience === "class") {
    const { data } = await db.from("sessions").select("starts_at, ends_at").eq("id", choice.sessionId).eq("cohort_id", cohortId).maybeSingle();
    if (!data) back(cohortId, "notice-audience-missing");
    label = `คาบ ${classTimeLabel(data.starts_at as string, data.ends_at as string)}`;
  }

  const { data, error } = await db.rpc("send_notice", {
    p_audience: choice.audience,
    p_body: parsed.body,
    p_cohort: cohortId,
    p_label: label,
    p_request_key: requestKey,
    p_round: choice.audience === "group" ? choice.roundId : null,
    p_session: choice.audience === "class" ? choice.sessionId : null,
    p_subject: parsed.subject,
  });
  if (error) {
    // Never log the notice itself: only the error.
    logDbError("hh69.send_notice", error);
    back(cohortId, hh69NoticeFailure(error.message));
  }
  const sent = data as { duplicate: boolean; id: string; in_app: number; not_linked: number };
  back(cohortId, `${sent.duplicate ? "notice-duplicate" : "notice-sent"}:${sent.in_app}/${sent.not_linked}`, sent.id);
}
