import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

/**
 * Lesson applications made in the hh69 registration app before the person became a club member,
 * linked to their member number (migration 20261219100000). Matching and linking run in SQL
 * functions that only the service role may call; server actions check the staff role first.
 * Reads of the link table and the entitlement history use the caller's session (RLS: staff see
 * their club, a member sees their own history).
 */

export type ApplicantSnapshot = {
  association_no?: string | null;
  booked_at?: string;
  booking_ref?: string;
  cohort_title?: string;
  emp_id?: string;
  first_name?: string;
  last_name?: string;
  nickname?: string | null;
  phone?: string;
  session_count?: number;
};

export type ApplicantChecks = { association_no?: boolean; employee_code?: boolean; name?: boolean; phone?: boolean };

export type ApplicantLink = {
  applicant: ApplicantSnapshot;
  checks: ApplicantChecks;
  created_at: string;
  decided_at: string | null;
  id: string;
  member_id: string;
  members?: { full_name: string; member_code: string | null } | null;
  method: "auto" | "manual" | "staff_confirmed";
  note: string | null;
  status: "linked" | "rejected" | "suggested" | "unlinked";
};

export type EntitlementEvent = {
  delta_sessions: number;
  event_type: string;
  id: number;
  member_code: string | null;
  occurred_at: string;
  reason: string | null;
  source: string;
  source_ref: string | null;
};

export type ApplicantSearchRow = {
  association_no: string | null;
  booked_at: string;
  booking_id: string;
  booking_ref: string;
  cohort_title: string;
  emp_id: string;
  first_name: string;
  last_name: string;
  linked_member_id: string | null;
  nickname: string | null;
  phone: string;
};

export const entitlementEventLabels: Record<string, string> = {
  attended: "เข้าเรียน",
  absent: "ขาดเรียน",
  booked: "จองคาบเรียน",
  cancel_credit_returned: "ยกเลิกคาบ ได้สิทธิ์คืน",
  granted: "ได้รับสิทธิ์เรียน",
  linked_member: "ผูกกับเลขสมาชิก",
  session_cancelled_credit_returned: "คาบถูกยกเลิก ได้สิทธิ์คืน",
  staff_adjustment: "เจ้าหน้าที่ปรับสิทธิ์",
  unlinked_member: "ยกเลิกการผูกเลขสมาชิก",
};

export const linkMethodLabels: Record<string, string> = {
  auto: "จับคู่อัตโนมัติ",
  manual: "เจ้าหน้าที่จับคู่เอง",
  staff_confirmed: "เจ้าหน้าที่ยืนยัน",
};

export const applicantCheckLabels: Array<[keyof ApplicantChecks, string]> = [
  ["employee_code", "รหัสพนักงาน"],
  ["phone", "เบอร์โทร"],
  ["name", "ชื่อ-นามสกุล"],
  ["association_no", "เลขสมาชิก สฟภ."],
];

const linkColumns = "id, member_id, status, method, checks, applicant, note, decided_at, created_at";

type Loaded<T> = { available: boolean; rows: T[] };

function loaded<T>(context: string, result: { data: unknown; error: { code?: string; message?: string } | null }): Loaded<T> {
  if (result.error) {
    // The tables arrive with migration 20261219100000; until then the panels say so instead of failing.
    if (classifyDbError(result.error) === "schema-outdated") return { available: false, rows: [] };
    logDbError(context, result.error);
    return { available: true, rows: [] };
  }
  return { available: true, rows: (result.data ?? []) as T[] };
}

/**
 * After a member is approved: link their earlier lesson applications (same employee code and name).
 * `linkMatches` false only lists them as suggestions, for staff who tick each one. Never throws.
 */
export async function runApplicantMatching(memberId: string, actorUserId: string | null, linkMatches = true) {
  try {
    const { data, error } = await createAdminClient().rpc("match_lesson_applicants", { actor: actorUserId, link_matches: linkMatches, target_member_id: memberId });
    if (error) {
      if (classifyDbError(error) !== "schema-outdated") logDbError("lessons.match_applicants", error);
      return null;
    }
    return data as { linked: number; suggested: number };
  } catch (error) {
    console.error("[lessons] match_applicants:", error instanceof Error ? error.message : String(error));
    return null;
  }
}

/** Suggestions waiting for a staff decision (admin members page). */
export async function loadApplicantQueue(supabase: SupabaseClient, clubId: string) {
  return loaded<ApplicantLink>(
    "lessons.applicant_queue",
    await supabase
      .from("lesson_applicant_links")
      .select(`${linkColumns}, members(full_name, member_code)`)
      .eq("club_id", clubId)
      .eq("status", "suggested")
      .order("created_at", { ascending: true })
      .limit(50),
  );
}

/** Applications linked to one member, newest first. */
export async function loadMemberApplicantLinks(supabase: SupabaseClient, memberId: string) {
  return loaded<ApplicantLink>(
    "lessons.member_applicant_links",
    await supabase.from("lesson_applicant_links").select(linkColumns).eq("member_id", memberId).eq("status", "linked").order("created_at", { ascending: false }),
  );
}

/**
 * One member's entitlement history, oldest first: their own events and those of applications
 * linked to them (some recorded before the link). public.entitlement_events_for lets only the
 * member or staff of their club read it; before migration 20261219110000 it falls back to the
 * member's own rows.
 */
export async function loadEntitlementEvents(supabase: SupabaseClient, memberId: string) {
  const viaFunction = await supabase.rpc("entitlement_events_for", { target_member: memberId });
  if (!viaFunction.error || classifyDbError(viaFunction.error) !== "schema-outdated") {
    return loaded<EntitlementEvent>("lessons.entitlement_events", viaFunction);
  }
  return loaded<EntitlementEvent>(
    "lessons.entitlement_events",
    await supabase
      .from("lesson_entitlement_events")
      .select("id, event_type, delta_sessions, reason, source, source_ref, member_code, occurred_at")
      .eq("member_id", memberId)
      .order("occurred_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(500),
  );
}

/** Staff search of applications for manual linking (service role; caller checked the staff role). */
export async function searchApplicants(clubId: string, search: string) {
  const { data, error } = await createAdminClient().rpc("search_lesson_applicants", { search, target_club_id: clubId });
  return loaded<ApplicantSearchRow>("lessons.search_applicants", { data, error });
}

/** "081-234-5678" → "081-xxx-5678" for lists shown to staff. */
export function maskPhone(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 9 ? `${digits.slice(0, 3)}-xxx-${digits.slice(-4)}` : (phone ?? "");
}
