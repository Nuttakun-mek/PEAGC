import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from "@/lib/audit";
import { type ApplicantChecks, type ApplicantSnapshot, runApplicantMatching } from "@/lib/lessons/applicant-links";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { normalizeEmployeeCode } from "@/lib/validation";

import { type DirectoryProfileRow, directoryProfileColumns } from "./matching";
import { buildMemberReview, type MemberReview, type ReviewApplicant, type ReviewMember } from "./review";

type PendingMember = ReviewMember & { id: string };

type ApplicantRow = {
  applicant: ReviewApplicant["applicant"];
  booking_id: string;
  checks: ApplicantChecks;
  linked_member_id: string | null;
  member_id: string;
};

/**
 * Reviews for the waiting members on one page: three queries in parallel however many there are.
 * The caller has checked the staff role (the lesson applications are read with the service role).
 */
export async function loadMemberReviews(supabase: SupabaseClient, clubId: string, members: PendingMember[]): Promise<Map<string, MemberReview>> {
  const reviews = new Map<string, MemberReview>();
  if (!members.length) return reviews;
  const codes = [...new Set(members.map((member) => normalizeEmployeeCode(member.employee_code)).filter((code): code is string => Boolean(code)))];

  const [directoryResult, activeResult, applicantResult] = await Promise.all([
    codes.length
      ? supabase.from("employee_directory").select(`employee_code, ${directoryProfileColumns}`).eq("club_id", clubId).in("employee_code", codes)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("employee_directory")
      .select("id", { count: "exact", head: true })
      .eq("club_id", clubId)
      .is("archived_at", null)
      .eq("membership_status", "active"),
    createAdminClient().rpc("review_lesson_applicants", { target_club_id: clubId, target_member_ids: members.map((member) => member.id) }),
  ]);
  if (directoryResult.error) logDbError("members.review directory", directoryResult.error);
  if (activeResult.error) logDbError("members.review directory count", activeResult.error);
  // The function arrives with migration 20261220100000; until then the cards show the directory only.
  if (applicantResult.error && classifyDbError(applicantResult.error) !== "schema-outdated") logDbError("members.review applicants", applicantResult.error);

  const directoryByCode = new Map(((directoryResult.data ?? []) as unknown as Array<DirectoryProfileRow & { employee_code: string }>).map((row) => [row.employee_code, row]));
  const applicantsByMember = new Map<string, ReviewApplicant[]>();
  for (const row of (applicantResult.data ?? []) as ApplicantRow[]) {
    const list = applicantsByMember.get(row.member_id) ?? [];
    list.push({
      applicant: row.applicant,
      bookingId: row.booking_id,
      checks: row.checks,
      linkedElsewhere: Boolean(row.linked_member_id) && row.linked_member_id !== row.member_id,
    });
    applicantsByMember.set(row.member_id, list);
  }

  for (const member of members) {
    const code = normalizeEmployeeCode(member.employee_code);
    reviews.set(
      member.id,
      buildMemberReview({
        applicants: applicantsByMember.get(member.id) ?? [],
        directory: (code && directoryByCode.get(code)) || null,
        directoryLoaded: (activeResult.count ?? 0) > 0,
        member,
      }),
    );
  }
  return reviews;
}

/** The directory row of an employee code as it is now (not as it was when the page was opened). */
export async function loadDirectoryRow(supabase: SupabaseClient, clubId: string, employeeCode: string | null) {
  const code = normalizeEmployeeCode(employeeCode);
  if (!code) return null;
  const { data, error } = await supabase.from("employee_directory").select(directoryProfileColumns).eq("club_id", clubId).eq("employee_code", code).maybeSingle();
  if (error) logDbError("members.approve directory", error);
  return (data ?? null) as DirectoryProfileRow | null;
}

/**
 * After an approval: run the automatic matching, then confirm the applications staff ticked on the
 * review card. Only this member's own open suggestions can be confirmed, so an altered form cannot
 * link anyone else's application. Never throws; returns how many applications are linked.
 */
export async function linkReviewedApplicants({
  actorUserId,
  clubId,
  memberId,
  pick,
  supabase,
}: {
  actorUserId: string;
  clubId: string;
  memberId: string;
  pick: (link: { booking_id: string; checks: ApplicantChecks }) => boolean;
  supabase: SupabaseClient;
}) {
  // Only suggest: an application staff left unticked must stay unlinked.
  const matched = await runApplicantMatching(memberId, actorUserId, false);
  if (!matched) return 0;
  let linked = matched.linked;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("lesson_applicant_links")
    .select("id, booking_id, checks, applicant")
    .eq("club_id", clubId)
    .eq("member_id", memberId)
    .eq("status", "suggested");
  if (error) logDbError("members.approve suggestions", error);
  for (const link of (data ?? []) as Array<{ applicant: ApplicantSnapshot; booking_id: string; checks: ApplicantChecks; id: string }>) {
    if (!pick(link)) continue;
    const { data: result, error: linkError } = await admin.rpc("decide_lesson_applicant_link", {
      actor: actorUserId,
      decision: "link",
      decision_note: "ยืนยันพร้อมการอนุมัติสมาชิก",
      target_link_id: link.id,
    });
    if (linkError) logDbError("members.approve link", linkError);
    if (result !== "linked") continue;
    linked += 1;
    await recordAudit(supabase, {
      action: "lesson_applicant.linked",
      actorUserId,
      after: { booking_id: link.booking_id, method: "staff_confirmed", status: "linked" },
      clubId,
      entityId: memberId,
      entityType: "members",
      metadata: { applicant: link.applicant, source: "admin.members.review" },
    });
  }
  return linked;
}
