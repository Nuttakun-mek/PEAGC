import { labelFor } from "@/lib/labels";
import { addDays } from "@/lib/membership/lifecycle";
import { matchReasonLabels, matchReasonOf } from "@/lib/membership/matching";
import type { MemberType } from "@/lib/membership/member-type";
import type { SavedCode } from "@/lib/lessons/coach-code";
import { type StatusTone, statusTone } from "@/lib/status";

/** Rows of the admin members page (list, review queue and edit view), and what they share. */

type DirectoryLink = {
  archived_at: string | null;
  employment_status: string | null;
  id: string;
  membership_status?: string | null;
};

export type Sponsor = { full_name: string; member_code: string | null };

export type MemberRow = {
  affiliation: string | null;
  /** reason staff gave the applicant when sending the application back or turning it down */
  applicant_message?: string | null;
  /** a turned-down application whose personal data was erased (PDPA, after 90 days) */
  personal_data_erased_at?: string | null;
  applicant_type?: string | null;
  archived_at?: string | null;
  /** typed by the applicant, until the association directory confirms or replaces it */
  association_member_code?: string | null;
  avatar_url?: string | null;
  coach_request_status?: string | null;
  created_at?: string | null;
  department: string | null;
  email: string | null;
  employee_code: string | null;
  employee_match_detail: {
    checks?: Record<string, boolean>;
    directory?: {
      affiliation?: string | null;
      department?: string | null;
      email?: string | null;
      employment_status?: string | null;
      full_name?: string | null;
    };
    flagged_at?: string;
    reason?: string;
    sponsor_code?: string;
  } | null;
  employee_directory?: DirectoryLink | null;
  employee_directory_id?: string | null;
  employee_match_status: string | null;
  full_name: string;
  handicap: number | null;
  id: string;
  joined_at: string | null;
  line_id: string | null;
  member_code: string | null;
  member_type_id: string | null;
  member_types: { is_instructor?: boolean; name: string } | null;
  membership_expires_at?: string | null;
  nickname: string | null;
  note: string | null;
  organization: string | null;
  phone: string | null;
  skill_level: string | null;
  sponsor?: Sponsor | null;
  sponsor_member_id?: string | null;
  status: string;
  status_reason?: string | null;
  /** sent back for changes (cleared when the applicant saves again) / saved again after that */
  review_returned_at?: string | null;
  resubmitted_at?: string | null;
  updated_at?: string | null;
  user_id?: string | null;
};

export type RawMemberRow = Omit<MemberRow, "employee_directory" | "member_types" | "sponsor"> & {
  employee_directory?: DirectoryLink | DirectoryLink[] | null;
  member_types: MemberRow["member_types"] | NonNullable<MemberRow["member_types"]>[];
  sponsor?: Sponsor | Sponsor[] | null;
};

/** A member who teaches: their number is the instructor code, kept on the instructor row. */
export type Instructor = { coachId: string; saved: SavedCode };

export const UUID_PATTERN = /^[0-9a-f-]{36}$/i;

/** Waiting for staff to check and approve. */
export function isWaiting(member: MemberRow) {
  return member.status === "pending_verification" && !member.archived_at;
}

export function first<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

export function normalizeRow(member: RawMemberRow): MemberRow {
  return {
    ...member,
    employee_directory: first(member.employee_directory),
    member_types: first(member.member_types),
    sponsor: first(member.sponsor),
  };
}

/** Result of comparing the member with the association directory (ฐานสมาชิกสมาคม). */
export const employeeMatchLabels: Record<string, string> = {
  directory_inactive: "ไม่ใช้งานในฐานสมาคม",
  directory_missing: "ไม่อยู่ในฐานสมาคมแล้ว",
  matched: "ตรงกับฐานสมาชิกสมาคม",
  mismatch: "ข้อมูลไม่ตรงฐานสมาคม",
  not_checked: "ยังไม่ตรวจกับฐานสมาคม",
  not_found: "ไม่พบในฐานสมาคม",
};

/** Stored reasons for ระงับ/หมดอายุ set by the daily job; free text from admins is shown as typed. */
export const statusReasonLabels: Record<string, string> = {
  application_rejected: "ไม่อนุมัติใบสมัคร",
  data_deletion_request: "ขอลบข้อมูล",
  left_directory: "ไม่อยู่ในฐานสมาคมเกินระยะผ่อนผัน",
  membership_expired: "ไม่ได้ต่ออายุตามกำหนด",
};

/**
 * The stored match result is a snapshot from sign-up. Re-check it against the directory row as
 * it is now, so a member never shows "matches the directory" when that row is gone, archived,
 * or no longer active (the dashboard and the directory page then disagreed with the badge).
 */
export function effectiveMatchStatus(member: MemberRow) {
  if (member.employee_match_status !== "matched") {
    return member.employee_match_status ?? "not_checked";
  }
  const directory = member.employee_directory;
  if (!member.employee_directory_id || !directory || directory.archived_at) {
    return "directory_missing";
  }
  if (directory.employment_status !== "active" || (directory.membership_status ?? "active") !== "active") {
    return "directory_inactive";
  }
  return "matched";
}

export function matchTone(status: string): StatusTone {
  // "No longer in / not active in the directory" needs a look, like a mismatch.
  return status.startsWith("directory_") ? "warning" : statusTone("employeeMatch", status);
}

/** Why the member is not matched, in Thai: the stored reason first, then the live directory check. */
export function mismatchLabel(member: MemberRow, match: string) {
  const reason = matchReasonOf(member.employee_match_detail);
  if (reason) return matchReasonLabels[reason];
  if (match === "matched" || match === "not_checked") return null;
  return labelFor(employeeMatchLabels, match);
}

/** What the member is, in a few words: their type, or that they asked to teach / come from outside. */
export function memberKindLabel(member: MemberRow) {
  if (member.member_types?.is_instructor) return member.member_types.name;
  if (member.coach_request_status === "requested") return "ขอเป็นผู้สอน";
  if (member.applicant_type === "external") return "บุคคลภายนอก";
  return member.member_types?.name ?? "ยังไม่ระบุประเภท";
}

export const sampleTypes: MemberType[] = [
  { id: "regular", is_instructor: false, name: "สมาชิกทั่วไป" },
  { id: "teacher", is_instructor: true, name: "ผู้สอน" },
];

export function sampleMembers(today: string): MemberRow[] {
  const base = {
    affiliation: "การไฟฟ้าส่วนภูมิภาค",
    avatar_url: null,
    created_at: "2026-11-01T03:00:00Z",
    department: "กองบริการ",
    employee_directory: null,
    employee_directory_id: null,
    handicap: null,
    line_id: null,
    member_type_id: "regular",
    member_types: { name: "สมาชิกทั่วไป" },
    note: null,
    organization: null,
    skill_level: null,
    sponsor: null,
    sponsor_member_id: null,
  } satisfies Partial<MemberRow>;
  return [
    {
      ...base,
      email: "member01@example.com",
      employee_code: "497901",
      employee_match_detail: { checks: { activeEmployee: true, activeMembership: true, email: true, fullName: false }, reason: "name_mismatch" },
      employee_match_status: "mismatch",
      full_name: "สมาชิก ตัวอย่างหนึ่ง",
      id: "sample-1",
      joined_at: null,
      member_code: null,
      nickname: "หนึ่ง",
      phone: "0812345678",
      status: "pending_verification",
    },
    {
      ...base,
      applicant_type: "external",
      created_at: "2026-11-02T03:00:00Z",
      department: null,
      email: "guest01@example.com",
      employee_code: null,
      employee_match_detail: { reason: "external", sponsor_code: "PEAGC-0003" },
      employee_match_status: "not_checked",
      full_name: "แขก รับเชิญ",
      id: "sample-2",
      joined_at: null,
      member_code: null,
      nickname: null,
      organization: "บริษัท ตัวอย่าง จำกัด",
      phone: "0899999999",
      sponsor: { full_name: "สมชาย ใจดี", member_code: "PEAGC-0003" },
      sponsor_member_id: "sample-3",
      status: "pending_verification",
    },
    {
      ...base,
      email: "somchai@example.com",
      employee_code: "497903",
      employee_directory: { archived_at: null, employment_status: "active", id: "d3", membership_status: "active" },
      employee_directory_id: "d3",
      employee_match_detail: { checks: { activeEmployee: true, activeMembership: true, email: true, fullName: true } },
      employee_match_status: "matched",
      full_name: "สมชาย ใจดี",
      id: "sample-3",
      joined_at: "2025-12-10",
      member_code: "PEAGC-0003",
      membership_expires_at: addDays(today, 18),
      nickname: "ชาย",
      phone: "0861112222",
      status: "active",
    },
    {
      ...base,
      email: null,
      employee_code: "497904",
      employee_match_detail: { flagged_at: `${addDays(today, -12)}T02:00:00Z`, reason: "left_directory" },
      employee_match_status: "mismatch",
      full_name: "วิภา รักกอล์ฟ",
      id: "sample-4",
      joined_at: "2024-05-01",
      member_code: "PEAGC-0004",
      nickname: "วิ",
      phone: "0870001111",
      status: "active",
    },
    {
      ...base,
      email: null,
      employee_code: "497905",
      employee_match_detail: { reason: "left_directory" },
      employee_match_status: "mismatch",
      full_name: "ประเสริฐ ตีไกล",
      id: "sample-5",
      joined_at: "2023-03-01",
      member_code: "PEAGC-0005",
      membership_expires_at: addDays(today, -5),
      nickname: null,
      phone: null,
      status: "expired",
      status_reason: "membership_expired",
    },
    {
      ...base,
      email: null,
      employee_code: "497906",
      employee_match_detail: { reason: "left_directory" },
      employee_match_status: "mismatch",
      full_name: "อำนาจ ไดรฟ์ไกล",
      id: "sample-6",
      joined_at: "2022-01-15",
      member_code: "PEAGC-0006",
      nickname: null,
      phone: "0890002222",
      status: "suspended",
      status_reason: "ไม่อยู่ในฐานสมาคมเกินระยะผ่อนผัน",
    },
  ];
}
