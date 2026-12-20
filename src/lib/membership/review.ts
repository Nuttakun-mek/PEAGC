import type { ApplicantChecks, ApplicantSnapshot } from "@/lib/lessons/applicant-links";

import { type DirectoryProfileRow, employeeMatchDetail, matchDirectory, namesMatch } from "./matching";

/**
 * Review of a member who is waiting for approval: what the club already knows about this employee
 * code (association directory, lesson applications) next to what the applicant typed. Pure, so the
 * card, the bulk approval and the tests share one set of rules.
 */

export type ReviewApplicant = {
  applicant: ApplicantSnapshot & { group_starts_at?: string | null };
  bookingId: string;
  checks: ApplicantChecks;
  /** Already linked to another member. */
  linkedElsewhere: boolean;
};

export type ReviewMember = { applicant_type?: string | null; email?: string | null; employee_code: string | null; full_name: string };

export type ReviewVerdict = "check" | "external" | "ready" | "unmatched";

export type MemberReview = {
  applicants: Array<ReviewApplicant & { preselected: boolean }>;
  directory: { preselected: boolean; row: DirectoryProfileRow; sameName: boolean; usable: boolean } | null;
  /** Differences staff should look at, in Thai. */
  issues: string[];
  verdict: ReviewVerdict;
};

/** Same employee code and same name: the link is ticked for staff. A new phone number is common. */
export function isSamePerson(checks: ApplicantChecks) {
  return Boolean(checks.employee_code && checks.name);
}

export function buildMemberReview({
  applicants,
  directory,
  directoryLoaded,
  member,
}: {
  applicants: ReviewApplicant[];
  directory: DirectoryProfileRow | null;
  /** False while the club has not imported the association directory: a missing code says nothing then. */
  directoryLoaded: boolean;
  member: ReviewMember;
}): MemberReview {
  const issues: string[] = [];
  let directoryResult: MemberReview["directory"] = null;

  if (directory) {
    const match = matchDirectory({ directory, email: member.email, fullName: member.full_name });
    const usable = Boolean(match.checks.activeMembership && match.checks.activeEmployee);
    const sameName = Boolean(match.checks.fullName);
    directoryResult = { preselected: usable && sameName, row: directory, sameName, usable };
    if (!usable) issues.push("พ้นสภาพในฐานสมาคม");
    if (!sameName) issues.push("ชื่อไม่ตรงกับฐานสมาคม");
  } else if (directoryLoaded && member.employee_code) {
    issues.push("ไม่พบรหัสในฐานสมาคม");
  }

  const reviewed = applicants.map((item) => ({ ...item, preselected: !item.linkedElsewhere && isSamePerson(item.checks) }));
  for (const item of applicants) {
    if (item.linkedElsewhere) issues.push("ใบสมัครเรียนเชื่อมกับสมาชิกคนอื่นแล้ว");
    else if (!item.checks.employee_code) issues.push("ใบสมัครเรียนใช้เบอร์เดียวกัน แต่รหัสพนักงานไม่ตรง");
    else {
      if (!item.checks.name) issues.push("ชื่อไม่ตรงกับใบสมัครเรียน");
      if (!item.checks.phone) issues.push("เบอร์โทรไม่ตรงกับใบสมัครเรียน");
    }
  }

  const found = Boolean(directory) || applicants.length > 0;
  const uniqueIssues = [...new Set(issues)];
  const verdict: ReviewVerdict =
    member.applicant_type === "external" && !found ? "external" : !found ? "unmatched" : uniqueIssues.length ? "check" : "ready";
  return { applicants: reviewed, directory: directoryResult, issues: uniqueIssues, verdict };
}

type MemberNames = { email?: string | null; first_name?: string | null; full_name: string; last_name?: string | null };

/**
 * Member columns filled from the directory row staff confirmed. The directory's spelling wins; the
 * name parts are replaced together or not at all, so first/last never disagree with the full name.
 */
export function directoryMemberFields(directory: DirectoryProfileRow, member: MemberNames, checkedAt: string) {
  const split = Boolean(directory.first_name && directory.last_name);
  const names = split
    ? { first_name: directory.first_name, full_name: directory.full_name, last_name: directory.last_name }
    : namesMatch(directory, member.full_name)
      ? { full_name: directory.full_name }
      : {};
  const fullName = "full_name" in names && names.full_name ? names.full_name : member.full_name;
  const match = matchDirectory({ directory, email: member.email, fullName });
  return {
    ...names,
    association_member_code: directory.association_member_code ?? null,
    association_member_type: directory.member_type ?? null,
    association_membership_status: directory.membership_status ?? null,
    bureau: directory.bureau ?? null,
    division: directory.division ?? null,
    employee_directory_id: directory.id,
    employee_match_checked_at: checkedAt,
    employee_match_detail: employeeMatchDetail(directory, match),
    employee_match_status: match.status,
    position: directory.position ?? null,
    section: directory.section ?? null,
    title_prefix: directory.title_prefix ?? null,
    work_line: directory.work_line ?? null,
    // Kept as typed when the directory has none.
    ...(directory.affiliation ? { affiliation: directory.affiliation } : {}),
    ...(directory.department ? { department: directory.department } : {}),
  };
}
