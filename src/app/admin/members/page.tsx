import Link from "next/link";
import { BadgeCheck, ChevronLeft, ChevronRight, Eye, FileLock2, KeyRound, Phone, Search, ShieldAlert } from "lucide-react";

import { bulkApproveMembers, createMember, resolveDataRequest, updateMember } from "@/app/admin/members/actions";
import { MemberEditView, MemberForm } from "@/app/admin/members/member-edit-view";
import { loadCoachRate } from "@/lib/lessons/coach-pay-load";
import { applyLifecycleFilter, applyMemberListFilters, memberListColumns, membersQuery, withSponsors } from "@/app/admin/members/member-query";
import {
  type Instructor,
  type MemberRow,
  type RawMemberRow,
  type Sponsor,
  UUID_PATTERN,
  effectiveMatchStatus,
  employeeMatchLabels,
  first,
  isWaiting,
  memberKindLabel,
  mismatchLabel,
  normalizeRow,
  sampleMembers,
  sampleTypes,
} from "@/app/admin/members/member-rows";
import { MemberReviewQueue, REVIEW_QUEUE_ID } from "@/app/admin/members/member-review-queue";
import { type MemberCodeReservation, MemberCodeReservations, RESERVED_CODES_LIST_ID } from "@/components/member-code-reservations";
import { Hh69NoMemberNotice } from "@/components/hh69/admin-schedule-notice";
import { LessonApplicantQueue } from "@/components/lesson-applicant-queue";
import { MemberReviewCard, reviewVerdictLabels } from "@/components/member-review-card";
import { PasswordRequestQueue } from "@/components/password-request-queue";
import { CoachRequestQueue } from "@/components/member-coach-role";
import { hh69SchemaMissing } from "@/lib/hh69/admin";
import { hh69LoadScheduleStatus } from "@/lib/hh69/admin-data";
import { HH69_SAMPLE_COHORT_ID } from "@/lib/hh69/admin-sample";
import type { Hh69ScheduleStatus } from "@/lib/hh69/project-flow";
import { type CoachCodeBook, coachCode, coachCodeProblem, nextCodeNo } from "@/lib/lessons/coach-code";
import { loadCoachCodeBook } from "@/lib/lessons/coach-code-load";
import { type ApplicantLink, loadApplicantQueue } from "@/lib/lessons/applicant-links";
import { buildMemberReview, type MemberReview, type ReviewVerdict } from "@/lib/membership/review";
import { loadMemberReviews } from "@/lib/membership/review-data";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { CreatePanel } from "@/components/create-panel";
import { MemberAvatar } from "@/components/member-avatar";
import { MembersBulkApproveBar } from "@/components/members-bulk-approve-bar";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { FilterSelect } from "@/components/ui/filter-select";
import { PageHeader } from "@/components/ui/page-header";
import { RowMenu, type RowMenuItem } from "@/components/ui/row-menu";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { formatPhone, formatThaiDateShort, formatThaiDateTime, orUnset, phoneHref } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import {
  type MemberLifecycle,
  addDays,
  bangkokToday,
  daysUntil,
  deriveLifecycle,
  memberLifecycleLabels,
} from "@/lib/membership/lifecycle";
import {
  MEMBERS_PAGE_SIZE,
  type MemberListFilters,
  memberListHref,
  memberSortLabels,
  memberSortOptions,
  parseMemberListParams,
} from "@/lib/membership/member-list";
import { matchReasonLabels, matchReasonOf, matchReasons } from "@/lib/membership/matching";
import { type MemberType, generalType, memberTypeProblem, parseTeachingLoad, teachingLoadText } from "@/lib/membership/member-type";
import { type MembershipSettings, defaultMembershipSettings, loadMembershipSettings } from "@/lib/membership/settings";
import type { StatusTone } from "@/lib/status";
import { classifyDbError, collectLoadErrors, dbFailureMessages, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { EMAIL_ERROR, HANDICAP_MAX, HANDICAP_MIN, PHONE_ERROR } from "@/lib/validation";

const AuditIcon = appIcons.audit;
const DownloadIcon = appIcons.download;
const EditIcon = appIcons.edit;

const BULK_FORM_ID = "bulk-approve-form";
/** How many waiting applicants the review queue steps through (the count above it is exact). */
const REVIEW_QUEUE_LIMIT = 200;

type AdminMembersPageProps = {
  searchParams: Promise<Record<string, string | undefined>>;
};

type DataRequest = { created_at: string; id: string; member_id: string; members: Sponsor | null; note: string | null };

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  "rate-cleared": "ลบค่าสอนต่อชั่วโมงแล้ว สรุปค่าสอนจะแสดงว่ายังไม่ได้ตั้ง",
  "rate-failed": "บันทึกค่าสอนไม่สำเร็จ ลองอีกครั้ง",
  "rate-invalid": "ค่าสอนต่อชั่วโมงต้องเป็นตัวเลข 0 ถึง 100,000 บาท (ทศนิยมได้ 2 ตำแหน่ง)",
  "rate-saved": "บันทึกค่าสอนต่อชั่วโมงแล้ว",
  "archive-failed": "ลบ (เก็บถาวร) สมาชิกไม่สำเร็จ",
  "member-archive-blocked": "ยังลบสมาชิกนี้ไม่ได้ เพราะยังมีการจองเรียนหรือการสมัครกิจกรรมที่ยังไม่ถึงวัน กรุณายกเลิกรายการเหล่านั้นก่อน",
  "member-archived": "ลบสมาชิกออกจากรายการแล้ว (เก็บถาวร ดูหรือกู้คืนได้ที่สถานะ \"เก็บถาวร\")",
  "member-restored": "กู้คืนสมาชิกแล้ว สถานะเป็น \"ไม่ใช้งาน\" กรุณาตั้งสถานะที่ต้องการแล้วบันทึก",
  "restore-failed": "กู้คืนสมาชิกไม่สำเร็จ",
  "text-corrupted": "ข้อความภาษาไทยเสียหาย (แสดงเป็น ???) กรุณาพิมพ์ใหม่ก่อนบันทึก",
  "update-not-found": "ไม่พบสมาชิกนี้ หรือบัญชีนี้ไม่มีสิทธิ์แก้ไข",
  "approve-changed": "ฐานสมาคมเปลี่ยนไปหลังจากเปิดหน้านี้ ยังไม่ได้อนุมัติ กรุณาตรวจข้อมูลอีกครั้ง",
  "approve-closed": "สมาชิกนี้ได้รับอนุมัติหรือเปลี่ยนสถานะไปแล้ว",
  "approve-failed": "อนุมัติสมาชิกไม่สำเร็จ",
  approved: "อนุมัติสมาชิกแล้ว",
  "application-reopened": "นำใบสมัครกลับมารอตรวจแล้ว ตรวจได้ที่ \"รอตรวจ\"",
  "application-erased": "นำกลับมาไม่ได้: ข้อมูลส่วนตัวของใบสมัครนี้ถูกลบแล้วตาม PDPA ให้ผู้สมัครสมัครใหม่",
  "review-decline-failed": "บันทึกไม่สำเร็จ กรุณาลองใหม่",
  "review-reason-long": "เหตุผลยาวเกิน 300 ตัวอักษร กรุณาย่อให้สั้นลง",
  "review-reason-required": "กรุณาพิมพ์เหตุผลถึงผู้สมัครก่อน ผู้สมัครจะเห็นข้อความนี้",
  "review-rejected": "บันทึกว่าไม่อนุมัติแล้ว ผู้สมัครจะเห็นเหตุผลเมื่อเข้าสู่ระบบ ย้อนได้ที่สถานะ \"เก็บถาวร\"",
  "review-returned": "ส่งใบสมัครกลับให้แก้ไขแล้ว ผู้สมัครจะเห็นเหตุผลเมื่อเข้าสู่ระบบ",
  "bulk-approve-failed": "อนุมัติไม่สำเร็จ สมาชิกที่เลือกอาจได้รับอนุมัติไปแล้ว หรือรหัสพนักงานซ้ำกับคนอื่น",
  "bulk-approved": "อนุมัติสมาชิกที่เลือกแล้ว",
  "bulk-none-selected": "ยังไม่ได้เลือกสมาชิก ติ๊กช่องหน้าชื่อก่อนกดอนุมัติ",
  "create-failed": "เพิ่มสมาชิกไม่สำเร็จ กรุณาตรวจเลขสมาชิกซ้ำหรือข้อมูลที่กรอก",
  created: "เพิ่มสมาชิกแล้ว",
  "data-request-archived": "เก็บถาวรสมาชิกตามคำขอลบข้อมูลแล้ว",
  "data-request-closed": "คำขอนี้ดำเนินการไปแล้ว",
  "data-request-rejected": "ปิดคำขอลบข้อมูลแล้ว (ไม่ลบ)",
  "password-request-dismissed": "ปิดคำขอแจ้งลืมรหัสผ่านแล้ว",
  "password-request-not-found": "คำขอนี้ถูกปิดไปแล้ว",
  "expiry-invalid": "วันหมดอายุไม่ถูกต้อง",
  "expiry-saved": "บันทึกวันหมดอายุแล้ว",
  "lifecycle-needs-reason": "กรุณาใส่เหตุผลก่อนบันทึก",
  "lifecycle-resign": "บันทึกพ้นสภาพ/ลาออกแล้ว",
  "lifecycle-resume": "คืนสิทธิ์สมาชิกแล้ว",
  "lifecycle-suspend": "ระงับสิทธิ์สมาชิกแล้ว",
  "missing-required": "กรุณากรอกชื่อ-นามสกุล",
  "member-code-generate-failed": "ออกเลขสมาชิกถัดไปไม่สำเร็จ กรุณาลองใหม่ หรือกรอกเลขเอง",
  "member-code-invalid": "เลขสมาชิกไม่ถูกต้อง พิมพ์ตัวเลข เช่น 100 หรือ PEAGC-0100 หรือเว้นว่างเพื่อใช้เลขถัดไป",
  "member-code-reserved": "จองเลขสมาชิกแล้ว การออกเลขอัตโนมัติจะข้ามเลขนี้",
  "applicant-linked": "ยืนยันการจับคู่ผู้สมัครเรียนกับสมาชิกแล้ว",
  "coach-approved": "ตั้งเป็นผู้สอนแล้ว สมาชิกเข้าหน้าผู้สอนได้ด้วยบัญชีเดิม และใช้เลขผู้สอนเป็นเลขสมาชิก",
  "coach-rejected": "บันทึกว่าไม่อนุมัติคำขอเป็นผู้สอนแล้ว",
  "coach-failed": "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "applicant-rejected": "บันทึกว่าไม่ใช่คนเดียวกันแล้ว ระบบจะไม่เสนอคู่นี้อีก",
  "applicant-not-open": "รายการนี้ถูกดำเนินการไปแล้ว",
  "applicant-already-linked": "ใบสมัครเรียนนี้ผูกกับสมาชิกคนอื่นแล้ว",
  "applicant-failed": "ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "member-code-released": "ยกเลิกการจองเลขสมาชิกแล้ว",
  "member-code-already-reserved": "เลขนี้ถูกจองไว้แล้ว",
  "member-code-reserve-failed": "จองเลขสมาชิกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "member-code-release-failed": "ยกเลิกการจองเลขสมาชิกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "member-code-taken": "เลขสมาชิกนี้ถูกใช้แล้ว (รวมสมาชิกที่ลบแล้ว) กรุณาใช้เลขอื่น หรือเว้นว่างเพื่อใช้เลขถัดไป",
  "update-failed": "แก้ไขสมาชิกไม่สำเร็จ",
  updated: "บันทึกการแก้ไขแล้ว",
  "phone-invalid": PHONE_ERROR,
  "email-invalid": EMAIL_ERROR,
  "handicap-invalid": `แต้มต่อต้องเป็นตัวเลขระหว่าง ${HANDICAP_MIN} ถึง ${HANDICAP_MAX}`,
  "type-failed": "บันทึกข้อมูลอื่นแล้ว แต่ยังไม่ได้เปลี่ยนประเภทสมาชิก",
  "approved-type-failed": "อนุมัติแล้ว แต่ยังไม่ได้เปลี่ยนประเภทสมาชิก",
  "coach-no-login": "สมาชิกนี้ยังไม่มีบัญชีเข้าสู่ระบบ จึงตั้งเป็นผู้สอนไม่ได้",
  "coach-not-active": "อนุมัติสมาชิกก่อน แล้วจึงตั้งเป็นผู้สอนได้",
  "coach-forbidden": "บัญชีนี้ไม่มีสิทธิ์ยืนยันผู้สอน",
  "instructor-archive-blocked": "สมาชิกนี้เป็นผู้สอน เปลี่ยนประเภทเป็นสมาชิกทั่วไปและเลือกผู้สอนแทนก่อน แล้วจึงลบได้",
  "coach-code-failed": "บันทึกข้อมูลสมาชิกแล้ว แต่เลขผู้สอนยังไม่เปลี่ยน",
  "employee-code-taken": "รหัสพนักงานนี้มีสมาชิกใช้อยู่แล้ว (หนึ่งรหัสพนักงานเป็นสมาชิกได้คนเดียว) กรุณาตรวจรหัส หรือแก้ไขสมาชิกเดิมแทน",
};

/** Banner tone for this page's own keys (the shared helper guesses from the wording). */
const successKeys = new Set([
  "application-reopened",
  "review-rejected",
  "review-returned",
  "bulk-approved",
  "rate-cleared",
  "rate-saved",
  "member-code-reserved",
  "member-code-released",
  "applicant-linked",
  "applicant-rejected",
  "coach-approved",
  "coach-rejected",
  "data-request-archived",
  "data-request-rejected",
  "password-request-dismissed",
  "expiry-saved",
  "lifecycle-resign",
  "lifecycle-resume",
  "lifecycle-suspend",
]);

const verdictTones: Record<ReviewVerdict, StatusTone> = { check: "warning", external: "info", ready: "success", unmatched: "neutral" };

/** Small check next to the name instead of a pill: matching the directory is the normal case. */
function MatchedMark() {
  return (
    <span className="inline-flex shrink-0" title={employeeMatchLabels.matched}>
      <BadgeCheck className="size-4 text-success" aria-hidden="true" />
      <span className="sr-only">{employeeMatchLabels.matched}</span>
    </span>
  );
}

/**
 * Rows: phones show name, number, status and one button (the rest under "⋯"); tablets add contact
 * and type; desktops a table with a header. The last column is the buttons, the same width on every row.
 */
const memberRowGrid =
  "md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.2fr)_8.5rem] xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_8.5rem]";
/** Read out with each value (the header row is visual). */
const cellLabel = "sr-only";
/** 44 px tall on phones, the usual size from md up. */
const tapTall = "max-md:h-11";
/** Changing a filter goes back to the first page and closes what was open. */
const filterResets = ["page", "member", "panel", "review", "row"];
const searchInput =
  "h-11 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-ink outline-none transition focus:border-brand-600 focus:ring-4 focus:ring-brand-600/10 md:h-10";

const lifecycleFilterOptions: Array<MemberLifecycle | "all"> = [
  "all",
  "pending",
  "active",
  "expiring",
  "expired",
  "suspended",
  "resigned",
  "inactive",
  "guest",
  "archived",
];

export default async function AdminMembersPage({ searchParams }: AdminMembersPageProps) {
  const params = await searchParams;
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: "/admin/members",
    requiredRole: "admin",
    searchParams: params,
  });
  await requireAdminArea("members", access);
  const canResetPassword = !access.isBypass && (await getSessionRoleKeys(access.clubId)).some((role) => role === "platform_owner" || role === "club_admin");

  const filters = parseMemberListParams(params);
  const today = bangkokToday();
  const showArchived = filters.lifecycle === "archived";
  // `member=<id>` opens that member's edit view instead of the list.
  const editingId = params.member && (access.isBypass || UUID_PATTERN.test(params.member)) ? params.member : null;
  // The review queue is open on the รอตรวจ filter, or after "ตรวจ" / an approval (`review=`).
  const reviewing = !editingId && (filters.lifecycle === "pending" || Boolean(params.review));

  let memberTypes = sampleTypes;
  let members: MemberRow[] = [];
  let totalCount = 0;
  let counts: Partial<Record<MemberLifecycle | "all", number>> = {};
  let leftDirectoryMembers: MemberRow[] = [];
  let dataRequests: DataRequest[] = [];
  let reservations: MemberCodeReservation[] = [];
  let applicantQueue: ApplicantLink[] = [];
  let scheduleStatus: Hh69ScheduleStatus[] = [];
  let reservationsAvailable = true;
  /** waiting applicants, oldest first: the order of the review queue */
  let queue: Array<{ full_name: string; id: string }> = [];
  let queueMember: MemberRow | null = null;
  let editMember: MemberRow | null = null;
  let reviewedName: string | null = null;
  let reviews = new Map<string, MemberReview>();
  let nextMemberCode: string | null = "PEAGC-0007";
  let codeBook: CoachCodeBook | null = null;
  const instructors = new Map<string, Instructor>();
  let activeCoaches: { id: string; name: string }[] = [];
  let openedLoad: string | null = null;
  // The instructor's hourly rate (lesson_coach_pay); undefined = not an instructor or not read.
  let openedRate: number | null | undefined;
  let settings: MembershipSettings = { ...defaultMembershipSettings };
  let schemaReady = true;
  let loadError: ReturnType<typeof collectLoadErrors> = null;

  if (access.isBypass) {
    const all = sampleMembers(today);
    const lifecycleOf = (member: MemberRow) => deriveLifecycle(member, today, settings.renewalNoticeDays);
    for (const member of all) {
      const key = lifecycleOf(member);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    counts.all = all.length;
    members = all.filter((member) => {
      if (filters.lifecycle !== "all" && lifecycleOf(member) !== filters.lifecycle) return false;
      if (filters.reason !== "all" && matchReasonOf(member.employee_match_detail) !== filters.reason) return false;
      if (filters.q && !`${member.full_name} ${member.member_code ?? ""} ${member.employee_code ?? ""}`.includes(filters.q)) return false;
      return true;
    });
    totalCount = members.length;
    editMember = editingId ? (all.find((member) => member.id === editingId) ?? null) : null;
    queue = all.filter(isWaiting).sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
    leftDirectoryMembers = all.filter((member) => member.employee_match_detail?.reason === "left_directory" && member.status === "active");
    dataRequests = [
      {
        created_at: `${addDays(today, -2)}T04:00:00Z`,
        id: "req-1",
        member_id: "sample-5",
        members: { full_name: "ประเสริฐ ตีไกล", member_code: "PEAGC-0005" },
        note: "ย้ายไปทำงานต่างประเทศ",
      },
    ];
    reviews = new Map([
      [
        "sample-1",
        buildMemberReview({
          applicants: [
            {
              applicant: { association_no: "10234", booking_ref: "HH-0012", cohort_title: "โครงการกอล์ฟคนละครึ่ง รุ่น 1", emp_id: "497901", first_name: "สมาชิก", group_starts_at: `${addDays(today, 7)}T10:00:00Z`, last_name: "ตัวอย่างหนึ่ง", phone: "0812345678", session_count: 10 },
              bookingId: "sample-booking",
              checks: { employee_code: true, name: true, phone: true },
              linkedElsewhere: false,
            },
          ],
          directory: { association_member_code: "10234", department: "กองบริการ", full_name: "นายสมาชิก ตัวอย่างหนึ่งหนึ่ง", id: "d1" },
          directoryLoaded: true,
          member: all[0],
        }),
      ],
      ["sample-2", buildMemberReview({ applicants: [], directory: null, directoryLoaded: true, member: all[1] })],
    ]);
    scheduleStatus = [{ cohort_id: HH69_SAMPLE_COHORT_ID, learners: 30, title: "โครงการกอล์ฟตัวอย่าง", unseated: 0, without_member: 27 }];
    reservations = [{ created_at: `${addDays(today, -5)}T03:00:00Z`, id: "res-1", member_code: "PEAGC-0009", note: "สำรองสำหรับประธานชมรม" }];
    applicantQueue = [
      {
        applicant: { booked_at: `${addDays(today, -20)}T03:00:00Z`, cohort_title: "โครงการกอล์ฟคนละครึ่ง รุ่น 1", emp_id: "497902", first_name: "ประเสริฐ", last_name: "ตีไกล", nickname: "เสริฐ", phone: "0891112222", session_count: 10 },
        checks: { association_no: false, employee_code: true, name: true, phone: false },
        created_at: `${today}T02:00:00Z`,
        decided_at: null,
        id: "sample-applicant",
        member_id: "sample-5",
        members: { full_name: "ประเสริฐ ตีไกล", member_code: "PEAGC-0105" },
        method: "staff_confirmed",
        note: null,
        status: "suggested",
      },
    ];
  } else if (access.clubId) {
    const supabase = await createClient();
    const clubId = access.clubId;
    // The list's own panels are not needed on the edit view; they start now and run with the rest.
    const listPanels = editingId
      ? null
      : Promise.all([
          membersQuery(supabase, clubId, "id, full_name, employee_code, member_code, employee_match_detail, status")
            .is("archived_at", null)
            .eq("status", "active")
            .eq("employee_match_detail->>reason", "left_directory")
            .order("full_name")
            .range(0, 49),
          // Lesson applications that partly match a new member (migration 20261219100000).
          loadApplicantQueue(supabase, clubId),
          // Learners of running projects who are not members yet (migration 20261221090000).
          hh69LoadScheduleStatus(supabase.schema("hh69"), clubId),
        ]);
    const [settingsResult, typeResult, nextCodeResult, reservationResult, codeResult, coachResult] = await Promise.all([
      loadMembershipSettings(supabase, clubId),
      supabase.from("member_types").select("id, name, is_instructor").eq("club_id", clubId).neq("status", "archived").order("is_instructor").order("name"),
      // Same function the save uses, so the hint matches the number that will be issued.
      supabase.rpc("next_member_code", { target_club_id: clubId }),
      // Reserved member numbers (table from migration 20261219090000; missing until it is applied).
      supabase.from("member_code_reservations").select("id, member_code, note, created_at").eq("club_id", clubId).order("member_code", { ascending: true }).limit(200),
      loadCoachCodeBook(supabase, clubId),
      supabase.from("lesson_coaches").select("id, user_id, type_id, code_no, full_name, nickname, status").eq("club_id", clubId).is("archived_at", null).order("created_at"),
    ]);
    codeBook = codeResult.book;
    activeCoaches = (coachResult.data ?? []).filter((row) => row.status === "active").map((row) => ({ id: row.id, name: row.nickname ? `${row.full_name} (${row.nickname})` : row.full_name }));
    for (const row of coachResult.data ?? []) {
      if (row.user_id && !instructors.has(row.user_id)) instructors.set(row.user_id, { coachId: row.id, saved: { no: row.code_no, typeId: row.type_id } });
    }
    settings = settingsResult.settings;
    schemaReady = classifyDbError(settingsResult.error) !== "schema-outdated";
    memberTypes = (typeResult.data ?? []) as MemberType[];
    nextMemberCode = typeof nextCodeResult.data === "string" ? nextCodeResult.data : null;
    if (reservationResult.error) {
      reservationsAvailable = classifyDbError(reservationResult.error) !== "schema-outdated";
      if (reservationsAvailable) logDbError("admin.members reservations", reservationResult.error);
    }
    reservations = (reservationResult.data ?? []) as MemberCodeReservation[];

    /** One member with everything the list shows, wherever they are in it. */
    const loadOne = async (memberId: string, legacy: boolean) => {
      const query = (old: boolean) => membersQuery(supabase, clubId, old ? memberListColumns.legacy : memberListColumns.current).eq("id", memberId).range(0, 0);
      const firstTry = await query(legacy);
      // Before the membership migration the newer columns are missing: ask again without them.
      const outdated = !legacy && Boolean(firstTry.error) && classifyDbError(firstTry.error) === "schema-outdated";
      const result = outdated ? await query(true) : firstTry;
      if (result.error) logDbError("admin.members member", result.error);
      const [row] = await withSponsors(supabase, clubId, ((result.data ?? []) as RawMemberRow[]).slice(0, 1));
      return { error: result.error, outdated, row: row ? normalizeRow(row) : null };
    };

    if (editingId) {
      const opened = await loadOne(editingId, !schemaReady);
      if (opened.outdated) schemaReady = false;
      editMember = opened.row;
      loadError = collectLoadErrors("admin.members", [
        { error: typeResult.error, label: "ประเภทสมาชิก" },
        { error: opened.error, label: "ข้อมูลสมาชิก" },
      ]);
      if (!schemaReady && !loadError) loadError = { labels: ["สถานะสมาชิกภาพ"], outdated: true };
      // What the instructor still teaches: asked for before they become a general member.
      if (editMember?.member_types?.is_instructor) {
        const { data, error } = await supabase.rpc("member_teaching_load", { target_member: editMember.id });
        if (error) logDbError("admin.members teaching load", error);
        openedLoad = teachingLoadText(parseTeachingLoad(data));
      }
      const openedCoach = editMember?.user_id ? instructors.get(editMember.user_id) : undefined;
      if (openedCoach) openedRate = await loadCoachRate(supabase, openedCoach.coachId);
      if (editMember && isWaiting(editMember)) reviews = await loadMemberReviews(supabase, clubId, [editMember]);
    } else {
      const from = (filters.page - 1) * MEMBERS_PAGE_SIZE;
      const listPage = (legacy: boolean) =>
        applyMemberListFilters(
          membersQuery(supabase, clubId, legacy ? memberListColumns.legacy : memberListColumns.current, { count: "exact" }),
          filters,
          { legacy, noticeDays: settings.renewalNoticeDays, today },
        ).range(from, from + MEMBERS_PAGE_SIZE - 1);
      const ctx = { legacy: !schemaReady, noticeDays: settings.renewalNoticeDays, today };
      const cardKeys: Array<MemberLifecycle | "all"> = ["all", "pending", "active", "expiring", "expired", "suspended"];

      const [firstListResult, requestResult, queueResult, ...countResults] = await Promise.all([
        listPage(!schemaReady),
        schemaReady
          ? supabase
              .from("member_data_requests")
              .select("id, member_id, note, created_at, members(full_name, member_code)")
              .eq("club_id", clubId)
              .eq("status", "open")
              .order("created_at", { ascending: true })
              .limit(50)
          : Promise.resolve({ data: [], error: null }),
        // Sent back for changes: last, after everyone who still waits for staff.
        (schemaReady
          ? applyLifecycleFilter(membersQuery(supabase, clubId, "id, full_name"), "pending", ctx).order("review_returned_at", { ascending: true, nullsFirst: true })
          : applyLifecycleFilter(membersQuery(supabase, clubId, "id, full_name"), "pending", ctx)
        )
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(0, REVIEW_QUEUE_LIMIT - 1),
        ...cardKeys.map((key) => applyLifecycleFilter(membersQuery(supabase, clubId, "id", { count: "exact", head: true }), key, ctx)),
      ]);
      let listResult = firstListResult;
      if (listResult.error && classifyDbError(listResult.error) === "schema-outdated" && schemaReady) {
        schemaReady = false;
        listResult = await listPage(true);
      }

      loadError = collectLoadErrors("admin.members", [
        { error: typeResult.error, label: "ประเภทสมาชิก" },
        { error: listResult.error, label: "รายชื่อสมาชิก" },
      ]);
      if (!schemaReady && !loadError) loadError = { labels: ["สถานะสมาชิกภาพ"], outdated: true };
      if (requestResult.error) logDbError("admin.members data requests", requestResult.error);
      if (queueResult.error) logDbError("admin.members review queue", queueResult.error);

      members = (await withSponsors(supabase, clubId, (listResult.data ?? []) as RawMemberRow[])).map(normalizeRow);
      totalCount = listResult.count ?? members.length;
      queue = (queueResult.data ?? []) as Array<{ full_name: string; id: string }>;
      dataRequests = ((requestResult.data ?? []) as Array<Omit<DataRequest, "members"> & { members: Sponsor | Sponsor[] | null }>).map((row) => ({
        ...row,
        members: first(row.members),
      }));
      counts = Object.fromEntries(cardKeys.map((key, index) => [key, countResults[index]?.count ?? 0]));

      const [leftResult, applicantResult, scheduleResult] = (await listPanels) ?? [];
      if (leftResult) leftDirectoryMembers = ((leftResult.data ?? []) as RawMemberRow[]).map(normalizeRow);
      if (applicantResult) applicantQueue = applicantResult.rows;
      if (scheduleResult) {
        scheduleStatus = scheduleResult.data;
        if (scheduleResult.error && !hh69SchemaMissing(scheduleResult.error)) logDbError("admin.members schedule_status", scheduleResult.error);
      }

      // The applicant on screen in the queue may not be on this page of the list.
      const currentId = reviewing ? (queue.find((item) => item.id === params.review) ?? queue[0])?.id : undefined;
      queueMember = currentId ? (members.find((member) => member.id === currentId) ?? (await loadOne(currentId, !schemaReady)).row) : null;
      // The name for the "approved" banner is looked up here, so it never goes into the address.
      if (params.row && UUID_PATTERN.test(params.row)) {
        reviewedName = members.find((member) => member.id === params.row)?.full_name ?? null;
        if (!reviewedName) {
          const { data } = await supabase.from("members").select("full_name").eq("club_id", clubId).eq("id", params.row).maybeSingle();
          reviewedName = data?.full_name ?? null;
        }
      }
      // Verdicts of the waiting rows on this page (the bulk bar's "ข้อมูลตรงกัน") and the queue's card.
      const waiting = members.filter(isWaiting);
      if (queueMember && isWaiting(queueMember) && !waiting.some((member) => member.id === queueMember?.id)) waiting.push(queueMember);
      reviews = await loadMemberReviews(supabase, clubId, waiting);
    }
  }

  if (access.isBypass && reviewing) {
    const currentId = (queue.find((item) => item.id === params.review) ?? queue[0])?.id;
    queueMember = currentId ? (sampleMembers(today).find((member) => member.id === currentId) ?? null) : null;
  }

  const defaultTypeId = generalType(memberTypes)?.id ?? "";
  // One instructor type: approving gives the next number of it. More than one: staff choose later.
  const onlyCoachType = codeBook?.types.length === 1 ? codeBook.types[0] : null;
  const nextCoachNo = onlyCoachType && codeBook ? nextCodeNo(codeBook.rows, onlyCoachType.id) : null;
  const nextInstructorCode = codeBook && onlyCoachType && nextCoachNo ? coachCode(codeBook.prefix, onlyCoachType.code, nextCoachNo) : null;
  const pageCount = Math.max(1, Math.ceil(totalCount / MEMBERS_PAGE_SIZE));
  // An applicant who wants to teach is approved on their own card, never in one go with the others.
  const canBulkApprove = (member: MemberRow) => isWaiting(member) && member.coach_request_status !== "requested";
  const pendingOnPage = members.filter(canBulkApprove);
  const readyOnPage = pendingOnPage.filter((member) => reviews.get(member.id)?.verdict === "ready").length;

  const baseMessage = params.status ? statusMessages[params.status] : null;
  let statusMessage = baseMessage;
  if (baseMessage && params.status === "employee-code-taken" && params.ref) statusMessage = `${baseMessage} · ใช้อยู่โดย ${params.ref}`;
  if (params.status === "coach-code-failed" && params.ref) statusMessage = `${baseMessage}: ${coachCodeProblem(params.ref)}`;
  if (params.status === "updated" && params.ref) statusMessage = `${baseMessage} · เลขสมาชิกใหม่ ${params.ref}`;
  if (params.status === "type-failed" && params.ref) statusMessage = `${baseMessage}: ${memberTypeProblem(params.ref)}`;
  if (params.status === "approved-type-failed") statusMessage = `อนุมัติ${reviewedName ? ` ${reviewedName} ` : ""}แล้ว แต่ยังไม่ได้เปลี่ยนประเภทสมาชิก: ${memberTypeProblem(params.ref ?? "")}`;
  if (reviewedName && params.status === "review-returned") statusMessage = `ส่งใบสมัครของ ${reviewedName} กลับให้แก้ไขแล้ว ผู้สมัครจะเห็นเหตุผลเมื่อเข้าสู่ระบบ`;
  if (reviewedName && params.status === "review-rejected") statusMessage = `บันทึกว่าไม่อนุมัติ ${reviewedName} แล้ว ผู้สมัครจะเห็นเหตุผลเมื่อเข้าสู่ระบบ ย้อนได้ที่สถานะ "เก็บถาวร"`;
  if (params.status === "approved") {
    const linked = Number(params.linked ?? 0);
    const sessions = Number(params.sessions ?? 0);
    statusMessage = [
      `อนุมัติ${reviewedName ? ` ${reviewedName} ` : "สมาชิก"}${params.teaches ? "เป็นผู้สอน" : ""}แล้ว`,
      params.code ? `เลขสมาชิก ${params.code}` : null,
      sessions > 0 ? `เชื่อมสิทธิ์เรียน ${sessions} คาบ` : linked > 0 ? `เชื่อมใบสมัครเรียน ${linked} รายการ` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (params.status === "bulk-approved") {
    statusMessage = `อนุมัติแล้ว ${params.approved ?? 0} คน${Number(params.skipped ?? 0) > 0 ? ` · ข้าม ${params.skipped} คน (อนุมัติไปแล้ว รหัสพนักงานซ้ำ หรือสมัครเป็นผู้สอนซึ่งต้องอนุมัติทีละคน)` : ""}`;
  }
  const bannerTone = params.status && successKeys.has(params.status) ? "success" : toneForStatus(params.status);
  const bypassExtra: Record<string, string> = access.isBypass ? { bypass: "admin" } : {};
  const hasFilters = Boolean(filters.q) || filters.lifecycle !== "all" || filters.reason !== "all" || filters.type !== "all";
  const href = (change: Partial<MemberListFilters> = {}, extra: Record<string, string> = {}) =>
    `/admin/members${memberListHref(filters, change, { ...bypassExtra, ...extra })}`;
  /** The list on screen (search, filters, page), for forms that come back to it. */
  const listQuery = memberListHref(filters, { page: filters.page });
  const clearHref = access.isBypass ? "/admin/members?bypass=admin" : "/admin/members";
  const exportHref = `/admin/members/export${memberListHref(filters, { page: 1 })}`;
  const editHref = (memberId: string) => `${href({ page: filters.page }, { member: memberId })}#member-${memberId}`;
  const reviewHref = (memberId: string) => `${href({ page: filters.page }, { review: memberId })}#${REVIEW_QUEUE_ID}`;
  const detailHref = (memberId: string) => `/admin/members/${memberId}${access.isBypass ? "?bypass=admin" : ""}`;
  const viewHref = (member: MemberRow) =>
    (member.user_id || access.isBypass) && !member.archived_at ? `/admin/members/${member.id}/view${access.isBypass ? "?bypass=admin" : ""}` : null;

  const statusBanners = (
    <>
      {statusMessage ? (
        <StatusBanner className="mt-4" floating tone={bannerTone}>
          {statusMessage}
        </StatusBanner>
      ) : null}

      <LoadErrorBanner className="mt-4" error={loadError} />

      {access.isBypass ? (
        <StatusBanner className="mt-4" tone="warning">
          โหมดผู้ดูแลทดลอง: แสดงข้อมูลตัวอย่าง บันทึกไม่ได้ (ต้องปิดโหมดนี้ก่อนเปิดใช้งานจริง)
        </StatusBanner>
      ) : null}
    </>
  );

  function reviewCard(member: MemberRow, next?: string | null) {
    const review = reviews.get(member.id);
    if (!review) {
      return <p className="mt-3 rounded-lg bg-canvas p-3 text-sm text-ink-muted">โหลดข้อมูลสำหรับเทียบไม่สำเร็จ กด &quot;แก้ข้อมูลก่อนอนุมัติ&quot; เพื่อตรวจและอนุมัติจากหน้าแก้ไข</p>;
    }
    return (
      <MemberReviewCard
        disabled={access.isBypass}
        key={`review:${member.id}:${member.updated_at ?? ""}`}
        list={listQuery}
        member={member}
        next={next}
        nextInstructorCode={nextInstructorCode}
        nextMemberCode={nextMemberCode}
        review={review}
        types={memberTypes}
      />
    );
  }

  // ---------- one member's edit view ----------
  if (editingId) {
    const backHref = `${href({ page: filters.page })}#member-${editingId}`;
    return (
      <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
        <div className="mx-auto w-full max-w-7xl">
          {statusBanners}
          {editMember ? (
            <div className="mt-2">
              <MemberEditView
                backHref={backHref}
                canResetPassword={canResetPassword}
                codeBook={codeBook}
                defaultTypeId={defaultTypeId}
                detailHref={detailHref(editMember.id)}
                disabled={access.isBypass}
                instructor={editMember.user_id ? instructors.get(editMember.user_id) : undefined}
                isBypass={access.isBypass}
                lifecycle={deriveLifecycle(editMember, today, settings.renewalNoticeDays)}
                list={listQuery}
                load={openedLoad}
                rate={openedRate}
                member={editMember}
                memberTypes={memberTypes}
                nextMemberCode={nextMemberCode}
                otherInstructors={activeCoaches.filter((coach) => coach.id !== instructors.get(editMember?.user_id ?? "")?.coachId)}
                review={isWaiting(editMember) ? reviewCard(editMember) : null}
                schemaReady={schemaReady}
                updateAction={updateMember}
                viewHref={viewHref(editMember)}
              />
              {/* Reserved numbers, suggested in the member-number field. */}
              <datalist id={RESERVED_CODES_LIST_ID}>
                {reservations.map((reservation) => (
                  <option key={reservation.id} value={reservation.member_code}>
                    {reservation.note ?? "เลขที่จองไว้"}
                  </option>
                ))}
              </datalist>
            </div>
          ) : (
            <div className="mt-2">
              <PageHeader title="ไม่พบสมาชิก" />
              <p className="mt-2 text-sm text-ink-muted">สมาชิกนี้อาจถูกลบไปแล้ว หรือลิงก์ไม่ถูกต้อง</p>
              <Link className={`${buttonClass("secondary")} ${tapTall} mt-4`} href={`${href({ page: filters.page })}#member-list-title`}>
                <ChevronLeft className="size-4" aria-hidden="true" />
                กลับรายชื่อสมาชิก
              </Link>
            </div>
          )}
        </div>
      </main>
    );
  }

  // ---------- the list ----------
  const queueIndex = queueMember ? queue.findIndex((item) => item.id === queueMember?.id) : -1;
  const queuePrev = queueIndex > 0 ? queue[queueIndex - 1] : null;
  const queueNext = queueIndex >= 0 ? (queue[queueIndex + 1] ?? null) : null;
  // After approving: the one after, or the one before when this was the last.
  const approveNext = queueNext ?? queuePrev;
  const pendingCount = counts.pending ?? queue.length;

  const filterCards: Array<{ filter: MemberLifecycle | "all"; label: string }> = [
    { filter: "all", label: "ทั้งหมด" },
    { filter: "pending", label: "รอตรวจ" },
    { filter: "active", label: "ใช้งาน" },
    { filter: "expiring", label: "ใกล้หมดอายุ" },
    { filter: "expired", label: "หมดอายุ" },
    { filter: "suspended", label: "ระงับ" },
  ];

  function renderRow(member: MemberRow) {
    const match = effectiveMatchStatus(member);
    const mismatch = mismatchLabel(member, match);
    const telHref = phoneHref(member.phone);
    const unit = member.department || member.organization;
    const lifecycle = deriveLifecycle(member, today, settings.renewalNoticeDays);
    const waiting = isWaiting(member);
    const verdict = waiting ? reviews.get(member.id)?.verdict : undefined;
    const current = queueMember?.id === member.id;
    const daysLeft = member.membership_expires_at ? daysUntil(member.membership_expires_at, today) : null;
    const memberView = viewHref(member);
    const lifecycleBadge = (
      <StatusBadge kind="memberLifecycle" status={lifecycle}>
        {memberLifecycleLabels[lifecycle]}
      </StatusBadge>
    );
    const menu: RowMenuItem[] = [
      ...(waiting ? [{ href: editHref(member.id), icon: <EditIcon className="size-4" />, label: "แก้ไขข้อมูล" }] : []),
      { href: detailHref(member.id), icon: <AuditIcon className="size-4" />, label: "ดูประวัติ" },
      ...(telHref ? [{ external: true, href: telHref, icon: <Phone className="size-4" />, label: `โทร ${formatPhone(member.phone)}` }] : []),
      ...(memberView ? [{ ariaLabel: `ดูแบบสมาชิก ${member.full_name}`, href: memberView, icon: <Eye className="size-4" />, label: "ดูแบบสมาชิก", prefetch: false }] : []),
      ...(canResetPassword && member.user_id && !member.archived_at && !waiting
        ? [{ ariaLabel: `รีเซ็ตรหัสผ่านของ ${member.full_name}`, href: `${detailHref(member.id)}#member-password`, icon: <KeyRound className="size-4" />, label: "รีเซ็ตรหัส" }]
        : []),
    ];

    return (
      <li
        className={`scroll-mt-24 px-4 py-2.5 sm:px-5 md:py-3 ${current || params.row === member.id ? "bg-brand-50/40" : ""}`}
        data-verdict={verdict}
        id={`member-${member.id}`}
        key={member.id}
      >
        <div className={`flex items-center gap-3 md:grid md:gap-4 ${memberRowGrid}`}>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {canBulkApprove(member) ? (
              <label className="-mx-2.5 -my-1 flex size-11 shrink-0 cursor-pointer items-center justify-center md:mx-0 md:h-9 md:w-6">
                <input
                  aria-label={`เลือก ${member.full_name}`}
                  className="size-5 accent-brand-600"
                  data-ready={verdict === "ready" ? "1" : undefined}
                  disabled={access.isBypass}
                  form={BULK_FORM_ID}
                  name="memberIds"
                  type="checkbox"
                  value={member.id}
                />
              </label>
            ) : null}
            <MemberAvatar avatarUrl={member.avatar_url} displayName={member.full_name} seed={member.member_code ?? member.id} size="xs" />
            <Link className="group flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-md md:min-h-0" href={detailHref(member.id)}>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-semibold text-ink group-hover:text-brand-600 group-hover:underline">{member.full_name}</span>
                {match === "matched" ? <MatchedMark /> : null}
                {member.nickname ? <span className="hidden shrink-0 text-sm font-normal text-ink-subtle sm:inline">({member.nickname})</span> : null}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-muted">
                <span className="tabular-nums">{orUnset(member.member_code, "ยังไม่ออกเลข")}</span>
                {member.employee_code ? <span className="hidden tabular-nums text-ink-subtle xl:inline">รหัส {member.employee_code}</span> : null}
                <span className="xl:hidden">{lifecycleBadge}</span>
                {waiting && member.review_returned_at ? <span className="text-xs font-semibold text-warning">ส่งกลับให้แก้ไขแล้ว</span> : null}
                {waiting && !member.review_returned_at && member.resubmitted_at ? <span className="text-xs font-semibold text-info">แก้ไขแล้วส่งใหม่</span> : null}
              </span>
            </Link>
          </div>

          <div className="hidden min-w-0 text-sm md:block">
            <span className={cellLabel}>ติดต่อ</span>
            {telHref ? (
              <a className="font-medium tabular-nums text-brand-600 hover:underline" href={telHref}>
                {formatPhone(member.phone)}
              </a>
            ) : (
              <p className="tabular-nums text-ink">{formatPhone(member.phone)}</p>
            )}
            {member.email ? <p className="hidden break-all text-ink-muted xl:block">{member.email}</p> : null}
          </div>

          <div className="hidden min-w-0 text-sm md:block">
            <span className={cellLabel}>ประเภท</span>
            <p className="text-ink">{memberKindLabel(member)}</p>
            {unit ? <p className="truncate text-ink-muted">{unit}</p> : null}
            {member.sponsor ? (
              <p className="text-ink-muted">
                รับรองโดย {member.sponsor.full_name}
                {member.sponsor.member_code ? <span className="tabular-nums"> ({member.sponsor.member_code})</span> : null}
              </p>
            ) : null}
            {mismatch ? (
              <p className="mt-1 xl:hidden">
                <StatusBadge tone={matchReasonOf(member.employee_match_detail) === "external" ? "info" : "warning"}>{mismatch}</StatusBadge>
              </p>
            ) : null}
          </div>

          <div className="hidden min-w-0 flex-wrap items-center gap-1.5 text-sm xl:flex">
            <span className={cellLabel}>สถานะ</span>
            {lifecycleBadge}
            {verdict ? <StatusBadge tone={verdictTones[verdict]}>{reviewVerdictLabels[verdict]}</StatusBadge> : null}
            {mismatch ? (
              <StatusBadge tone={matchReasonOf(member.employee_match_detail) === "external" ? "info" : "warning"}>{mismatch}</StatusBadge>
            ) : null}
          </div>

          <div className="hidden min-w-0 text-sm xl:block">
            <span className={cellLabel}>ใช้ได้ถึง</span>
            {member.membership_expires_at ? (
              <>
                <p className="tabular-nums text-ink">{formatThaiDateShort(member.membership_expires_at)}</p>
                {daysLeft !== null && daysLeft >= 0 && lifecycle === "expiring" ? <p className="text-xs text-warning">อีก {daysLeft} วัน</p> : null}
              </>
            ) : (
              <p className="text-ink-subtle">ไม่มีวันหมดอายุ</p>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2">
            {waiting ? (
              <Link
                aria-current={current ? "true" : undefined}
                className={`${buttonClass(current ? "secondary" : "primary", "sm")} ${tapTall}`}
                href={reviewHref(member.id)}
              >
                ตรวจ
              </Link>
            ) : (
              <Link className={`${buttonClass("secondary", "sm")} ${tapTall}`} href={editHref(member.id)}>
                <EditIcon className="size-4" aria-hidden="true" />
                แก้ไข
              </Link>
            )}
            <RowMenu items={menu} label={`ตัวเลือกเพิ่มเติม ${member.full_name}`} />
          </div>
        </div>
      </li>
    );
  }

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-7xl">
        <PageHeader
          actions={
            access.isBypass ? (
              <button className={`${buttonClass("secondary", "md")} ${tapTall}`} disabled type="button">
                <DownloadIcon className="size-4" aria-hidden="true" />
                ดาวน์โหลด CSV
              </button>
            ) : (
              <a className={`${buttonClass("secondary", "md")} ${tapTall}`} download href={exportHref}>
                <DownloadIcon className="size-4" aria-hidden="true" />
                ดาวน์โหลด CSV
              </a>
            )
          }
          description="กดชื่อเพื่อดูประวัติสมาชิก กด “แก้ไข” เพื่อแก้ข้อมูลหรือเปลี่ยนสถานะ"
          title="รายชื่อสมาชิก"
        />

        {statusBanners}

        <nav aria-label="กรองตามสถานะ" className="mt-6 grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-6">
          {filterCards.map((item) => {
            const current = filters.lifecycle === item.filter;
            const value = counts[item.filter] ?? 0;
            const attention = (item.filter === "pending" || item.filter === "expiring") && value > 0;
            return (
              <Link
                aria-current={current ? "page" : undefined}
                className={`rounded-xl border bg-white px-3 py-2 shadow-card transition hover:border-brand-600 sm:px-4 sm:py-3 ${
                  current ? "border-brand-600 ring-2 ring-brand-600/15" : "border-line"
                }`}
                href={href({ lifecycle: item.filter })}
                key={item.filter}
              >
                <span className="block truncate text-sm font-medium text-ink-muted">{item.label}</span>
                <span className={`mt-0.5 block text-h2 font-semibold tabular-nums ${attention ? "text-warning" : "text-ink"}`}>
                  {value.toLocaleString("th-TH")}
                  <span className="ml-1 text-sm font-medium text-ink-subtle">คน</span>
                </span>
              </Link>
            );
          })}
        </nav>

        {queue.length ? (
          <MemberReviewQueue
            card={queueMember ? reviewCard(queueMember, approveNext?.id ?? null) : null}
            closeHref={`${href({ lifecycle: filters.lifecycle === "pending" ? "all" : filters.lifecycle, page: filters.lifecycle === "pending" ? 1 : filters.page })}#member-list-title`}
            current={queueMember}
            detailHref={queueMember ? detailHref(queueMember.id) : null}
            editHref={queueMember ? editHref(queueMember.id) : null}
            nextHref={queueNext ? reviewHref(queueNext.id) : null}
            position={queueIndex + 1}
            prevHref={queuePrev ? reviewHref(queuePrev.id) : null}
            startHref={reviewHref(queue[0].id)}
            total={Math.max(pendingCount, queue.length)}
          />
        ) : null}

        {dataRequests.length ? (
          <section aria-labelledby="data-requests-title" className="mt-6 rounded-xl border border-danger/20 bg-white p-5 shadow-card">
            <div className="flex items-start gap-3">
              <FileLock2 className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 className="text-h3 font-semibold text-ink" id="data-requests-title">
                  คำขอลบข้อมูล <span className="tabular-nums">{dataRequests.length}</span> รายการ
                </h2>
                <p className="mt-1 text-sm text-ink-muted">เก็บถาวรสมาชิกเพื่อปิดบัญชี หรือปิดคำขอพร้อมเหตุผลที่ยังลบไม่ได้</p>
                <ul className="mt-3 grid gap-3">
                  {dataRequests.map((request) => (
                    <li className="grid gap-3 rounded-lg border border-line p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-end" key={request.id}>
                      <div className="min-w-0 text-sm">
                        <Link className="font-semibold text-ink hover:text-brand-600 hover:underline" href={detailHref(request.member_id)}>
                          {request.members?.full_name ?? "สมาชิก"}
                        </Link>
                        {request.members?.member_code ? <span className="ml-1 tabular-nums text-ink-muted">{request.members.member_code}</span> : null}
                        <p className="text-ink-muted">ขอเมื่อ {formatThaiDateTime(request.created_at)}</p>
                        {request.note ? <p className="text-ink">เหตุผล: {request.note}</p> : null}
                      </div>
                      <form action={resolveDataRequest} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                        <input name="requestId" type="hidden" value={request.id} />
                        <label className="block">
                          <span className={fieldLabel}>บันทึกการดำเนินการ</span>
                          <input className={fieldInputClass("sm")} disabled={access.isBypass} maxLength={500} name="note" placeholder="เช่น โทรยืนยันแล้ว" />
                        </label>
                        <ConfirmSubmitButton
                          className={buttonClass("danger", "sm")}
                          confirmLabel="เก็บถาวร"
                          disabled={access.isBypass}
                          message={`เก็บถาวร ${request.members?.full_name ?? "สมาชิก"} และปิดคำขอ สมาชิกจะเข้าใช้งานไม่ได้`}
                          name="decision"
                          title="ปิดบัญชีตามคำขอ"
                          value="archive"
                        >
                          เก็บถาวรสมาชิก
                        </ConfirmSubmitButton>
                        <button className={buttonClass("secondary", "sm")} disabled={access.isBypass} name="decision" type="submit" value="reject">
                          ปิดคำขอ (ไม่ลบ)
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        ) : null}

        <PasswordRequestQueue clubId={access.clubId ?? null} isBypass={access.isBypass} suffix={access.isBypass ? "?bypass=admin" : ""} />
        <Hh69NoMemberNotice rows={scheduleStatus} />
        <LessonApplicantQueue disabled={access.isBypass} rows={applicantQueue} suffix={access.isBypass ? "?bypass=admin" : ""} />
        <CoachRequestQueue clubId={access.clubId ?? null} isBypass={access.isBypass} />

        {leftDirectoryMembers.length ? (
          <section aria-labelledby="left-directory-title" className="mt-6 rounded-xl border border-warning/25 bg-warning-bg p-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 className="text-h3 font-semibold text-warning" id="left-directory-title">
                  ไม่อยู่ในฐานสมาคมเดือนล่าสุด <span className="tabular-nums">{leftDirectoryMembers.length}</span> คน
                </h2>
                <p className="mt-1 text-sm text-ink-muted">ยังจองได้ระหว่างผ่อนผัน {settings.directoryGraceDays} วัน ครบแล้วระงับสิทธิ์จองเอง</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {leftDirectoryMembers.map((member) => {
                    const flaggedAt = member.employee_match_detail?.flagged_at;
                    const flaggedDate = flaggedAt && !Number.isNaN(new Date(flaggedAt).getTime()) ? bangkokToday(new Date(flaggedAt)) : null;
                    const suspendOn = flaggedDate ? addDays(flaggedDate, settings.directoryGraceDays) : null;
                    return (
                      <Link
                        className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink transition hover:border-brand-600"
                        href={editHref(member.id)}
                        key={member.id}
                      >
                        <span className="font-semibold">{member.full_name}</span>
                        {member.employee_code ? (
                          <span className="text-xs text-ink-subtle">
                            รหัสพนักงาน <span className="tabular-nums">{member.employee_code}</span>
                          </span>
                        ) : null}
                        {suspendOn ? <span className="text-xs font-medium text-warning">ระงับ {formatThaiDateShort(suspendOn)}</span> : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        <CreatePanel
          defaultOpen={Boolean(
            params.status && !params.member && params.panel !== "reservations" && toneForStatus(params.status) === "error" && !params.status.startsWith("bulk") && !params.review,
          )}
          hint={nextMemberCode ? `เลขสมาชิกถัดไป ${nextMemberCode}` : undefined}
          title="เพิ่มสมาชิกใหม่"
        >
          <MemberForm
            action={createMember}
            defaultTypeId={defaultTypeId}
            disabled={access.isBypass}
            list={listQuery}
            memberTypes={memberTypes}
            nextMemberCode={nextMemberCode}
          />
        </CreatePanel>

        <MemberCodeReservations
          available={reservationsAvailable}
          defaultOpen={params.panel === "reservations"}
          disabled={access.isBypass}
          reservations={reservations}
        />

        <section aria-labelledby="member-list-title" className="mt-6 rounded-xl border border-line bg-white shadow-card">
          <div className="border-b border-line p-4 sm:p-5">
            <h2 className="scroll-mt-20 text-h3 font-semibold text-ink" id="member-list-title">
              {showArchived
                ? "สมาชิกที่เก็บถาวร"
                : filters.lifecycle === "all"
                  ? "สมาชิก"
                  : `สมาชิก${memberLifecycleLabels[filters.lifecycle]}`}{" "}
              <span className="tabular-nums">{totalCount.toLocaleString("th-TH")}</span> คน
            </h2>
            {/* The search has a button; the filters apply as soon as they are changed. */}
            <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
              <form className="flex min-w-0 gap-2 lg:w-96" role="search">
                {access.isBypass ? <input name="bypass" type="hidden" value="admin" /> : null}
                {filters.lifecycle !== "all" ? <input name="filter" type="hidden" value={filters.lifecycle} /> : null}
                {filters.reason !== "all" ? <input name="reason" type="hidden" value={filters.reason} /> : null}
                {filters.type !== "all" ? <input name="type" type="hidden" value={filters.type} /> : null}
                {filters.sort !== memberSortOptions[0] ? <input name="sort" type="hidden" value={filters.sort} /> : null}
                <label className="relative block min-w-0 flex-1">
                  <span className="sr-only">ค้นหาด้วยชื่อ เลขสมาชิก รหัสพนักงาน เบอร์โทร หรืออีเมล</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden="true" />
                  <input className={searchInput} defaultValue={filters.q} name="q" placeholder="ชื่อ เลข รหัส หรือเบอร์โทร" type="search" />
                </label>
                <button className={`${buttonClass("primary")} ${tapTall}`} type="submit">
                  ค้นหา
                </button>
              </form>
              <div className="flex items-center gap-2 overflow-x-auto lg:flex-wrap lg:overflow-visible">
                <FilterSelect
                  allLabel="ทุกสถานะ"
                  label="สถานะ"
                  name="filter"
                  options={lifecycleFilterOptions.flatMap((value) => (value === "all" ? [] : [{ label: memberLifecycleLabels[value], value }]))}
                  resets={filterResets}
                  value={filters.lifecycle === "all" ? "" : filters.lifecycle}
                />
                {memberTypes.length > 1 ? (
                  <FilterSelect
                    allLabel="ทุกประเภท"
                    label="ประเภทสมาชิก"
                    name="type"
                    options={memberTypes.map((item) => ({ label: item.name, value: item.id }))}
                    resets={filterResets}
                    value={filters.type === "all" ? "" : filters.type}
                  />
                ) : null}
                <FilterSelect
                  allLabel="ฐานสมาคม: ทั้งหมด"
                  label="เหตุผลที่ไม่ตรงฐาน"
                  name="reason"
                  options={matchReasons.map((value) => ({ label: matchReasonLabels[value], value }))}
                  resets={filterResets}
                  value={filters.reason === "all" ? "" : filters.reason}
                />
                <FilterSelect
                  allLabel={`เรียง: ${memberSortLabels[memberSortOptions[0]]}`}
                  label="เรียงตาม"
                  name="sort"
                  options={memberSortOptions.slice(1).map((value) => ({ label: `เรียง: ${memberSortLabels[value]}`, value }))}
                  resets={filterResets}
                  value={filters.sort === memberSortOptions[0] ? "" : filters.sort}
                />
                {hasFilters ? (
                  <Link className={`${buttonClass("ghost")} ${tapTall} shrink-0`} href={clearHref}>
                    ล้างตัวกรอง
                  </Link>
                ) : null}
              </div>
            </div>
          </div>

          {pendingOnPage.length ? (
            <form action={bulkApproveMembers} id={BULK_FORM_ID}>
              <MembersBulkApproveBar disabled={access.isBypass} formId={BULK_FORM_ID} ready={readyOnPage} total={pendingOnPage.length} />
            </form>
          ) : null}

          {members.length ? (
            <>
              {/* Column headers (desktop). Smaller screens read each value with its own label. */}
              <div
                aria-hidden="true"
                className={`hidden gap-4 border-b border-line bg-canvas px-5 py-2.5 text-xs font-medium text-ink-subtle xl:grid ${memberRowGrid}`}
              >
                <span>สมาชิก</span>
                <span>ติดต่อ</span>
                <span>ประเภท · หน่วยงาน</span>
                <span>สถานะ</span>
                <span>ใช้ได้ถึง</span>
                <span />
              </div>

              <ul className="divide-y divide-line">{members.map(renderRow)}</ul>

              {pageCount > 1 ? (
                <nav aria-label="เลือกหน้า" className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm">
                  <p className="text-ink-muted">
                    หน้า <span className="tabular-nums">{filters.page}</span> จาก <span className="tabular-nums">{pageCount}</span> · คนที่{" "}
                    <span className="tabular-nums">
                      {((filters.page - 1) * MEMBERS_PAGE_SIZE + 1).toLocaleString("th-TH")}–
                      {Math.min(filters.page * MEMBERS_PAGE_SIZE, totalCount).toLocaleString("th-TH")}
                    </span>
                  </p>
                  <div className="flex gap-2">
                    {filters.page > 1 ? (
                      <Link className={`${buttonClass("secondary", "sm")} ${tapTall}`} href={href({ page: filters.page - 1 })} rel="prev">
                        <ChevronLeft className="size-4" aria-hidden="true" />
                        ก่อนหน้า
                      </Link>
                    ) : null}
                    {filters.page < pageCount ? (
                      <Link className={`${buttonClass("secondary", "sm")} ${tapTall}`} href={href({ page: filters.page + 1 })} rel="next">
                        ถัดไป
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                </nav>
              ) : null}
            </>
          ) : (
            <div className="px-5 py-10 text-center">
              <p className="text-sm text-ink-muted">
                {filters.page > 1
                  ? "หน้านี้ไม่มีรายชื่อแล้ว"
                  : filters.lifecycle === "pending" && !filters.q && filters.reason === "all" && filters.type === "all"
                    ? "ไม่มีผู้สมัครรอตรวจแล้ว"
                    : hasFilters
                      ? "ไม่พบสมาชิกที่ตรงกับคำค้นหรือตัวกรองนี้"
                      : "ยังไม่มีสมาชิก กด \"เพิ่มสมาชิกใหม่\" ด้านบนเพื่อเพิ่มคนแรก"}
              </p>
              {hasFilters || filters.page > 1 ? (
                <Link className={`${buttonClass("secondary")} ${tapTall} mt-3`} href={clearHref}>
                  {filters.page > 1 && !hasFilters ? "กลับหน้าแรก" : "ล้างตัวกรอง"}
                </Link>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
