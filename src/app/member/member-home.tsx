import Link from "next/link";
import { ArrowLeft, Check, ListTodo, LogOut, MapPin, ShieldAlert } from "lucide-react";

import { signOut } from "@/app/actions/auth";
import { staffHomeFor } from "@/lib/auth/roles";
import { getSessionRoles } from "@/lib/auth/session";
import { AuthCard } from "@/components/auth-card";
import { CLUB_NAME, ClubCrest } from "@/components/brand";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsMemberHandicap } from "@/components/events-member-handicap";
import { EventsMemberScoreCards } from "@/components/events-member-score-cards";
import { EmptyNote, EventTodos, MemberEventsSection, Meta, NO_VENUE, NextEvent, type OpenEvent, type SeatCount, TodoItem } from "@/components/member-events-section";
import { MemberLiveScoringPrompt } from "@/components/member-live-scoring-prompt";
import { MemberMeritLink } from "@/components/member-merit-link";
import { MemberProjectLessons } from "@/components/member-project-lessons";
import { SignupHistory } from "@/components/member-signup-history";
import type { MemberHomeData } from "@/lib/members/member-home";
import { type MyEvent, loadMyEvents, myEventLink, needsAction, noticeLink, rankLabel } from "@/lib/members/my-events";
import { signupHistory } from "@/lib/members/signup-history";
import { withBoards } from "@/lib/hh69/class-board";
import { loadLearnerExtras, sampleLearnerExtras } from "@/lib/hh69/learner-load";
import { courseSummary } from "@/lib/hh69/learner-summary";
import { loadMyProjects, sampleMyProjects } from "@/lib/hh69/my-projects";
import { myProjects as myProjectsOf } from "@/lib/hh69/project-flow";
import type { ClassBoard } from "@/lib/hh69/self-service";
import { LessonsMemberSummary } from "@/components/lessons-member-summary";
import { MembershipMemberCard } from "@/components/membership-member-card";
import { MemberSection, memberCard } from "@/components/member-section";
import { EnvBadge } from "@/components/env-badge";
import { MemberTabBar } from "@/components/member-tab-bar";
import { MemberPaymentHistory } from "@/components/payments-member-history";
import { PointsMemberSection } from "@/components/points-member-section";
import { PushToggle } from "@/components/push-toggle";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { UNSET, formatThaiDate, formatThaiDateLong, formatThaiDateShort, formatThaiDateTime, formatThaiTime } from "@/lib/display";
import { usesEntryForm } from "@/lib/entries/labels";
import { appIcons } from "@/lib/icons";
import {
  type LessonBookingSettings,
  bangkokDate,
  cancelDeadline,
  defaultLessonBookingSettings,
  lessonStartAt,
  needsAnnouncementAck,
} from "@/lib/lessons/booking";
import type { AccessContext } from "@/lib/auth/access";
import type { ModuleState } from "@/lib/modules";
import { getClubModules } from "@/lib/modules-server";
import { sampleMemberNotifications } from "@/lib/notifications/samples";
import { loadPaymentSettings } from "@/lib/payments/settings";
import { pushPublicKey } from "@/lib/push/config";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { cancelLessonBooking, markNotificationsRead } from "@/app/member/actions";

/** An instructor or a staff member on their own member page: the way back to where they work. */
function WorkLink({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <Link className={`${buttonClass("secondary", "md")} w-full sm:w-fit`} href={href}>
      <ArrowLeft aria-hidden="true" className="size-4" />
      {href === "/coach" ? "กลับหน้าผู้สอน" : "กลับหน้าเจ้าหน้าที่"}
    </Link>
  );
}

/** Always at the top of the page, next to the member's name: icon only on phones. */
function SignOutButton({ className }: { className: string }) {
  return (
    <form action={signOut} className={className}>
      <button className={`${buttonClass("ghost", "sm")} min-h-11 min-w-11 sm:min-h-0`} title="ออกจากระบบ" type="submit">
        <LogOut aria-hidden="true" className="size-4" />
        <span className="sr-only sm:not-sr-only">ออกจากระบบ</span>
      </button>
    </form>
  );
}

/** Staff looking at this page as a member (/admin/members/<id>/view): nothing on it can be used. */
export type MemberHomeViewer = {
  /** boards: missing before migration 20261222090000 */
  data: MemberHomeData & { boards?: ClassBoard[] };
  memberId: string;
  /** staff role may read payment records */
  payments: boolean;
};

const AwardIcon = appIcons.awards;
const CalendarIcon = appIcons.calendar;
const CoachIcon = appIcons.coach;
const EditIcon = appIcons.edit;
const EnrollIcon = appIcons.enroll;
const LessonsIcon = appIcons.lessons;
const NewsIcon = appIcons.news;
const NotificationsIcon = appIcons.notifications;
const RescheduleIcon = appIcons.reschedule;
const ScoresIcon = appIcons.scores;
const WaitlistIcon = appIcons.waitlist;

const statusMessages: Record<string, string> = {
  "admin-required": "บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล",
  "already-registered": "สมัครกิจกรรมนี้ไว้แล้ว",
  "lesson-already-booked": "จองรอบนี้ไว้แล้ว",
  "lesson-announcement-acked": "รับทราบประกาศแล้ว",
  "lesson-announcement-failed": "บันทึกไม่สำเร็จ ลองอีกครั้ง",
  "lesson-announcement-required": "กดรับทราบประกาศก่อนจอง",
  "lesson-cancel-locked": "เลยกำหนดยกเลิกแล้ว ติดต่อผู้ดูแล",
  "lesson-changed-waitlisted": "เปลี่ยนรอบแล้ว อยู่ในคิวสำรอง",
  "lesson-limit": "จองครบจำนวนสูงสุดแล้ว",
  "lesson-not-open": "ยังไม่เปิดลงทะเบียน",
  "lesson-overlap": "เวลาชนกับรอบที่จองไว้",
  "lesson-started": "รอบนี้เริ่มเรียนแล้ว",
  "lesson-waitlisted": "รอบนี้เต็ม คุณอยู่ในคิวสำรอง",
  "lesson-window-closed": "ปิดลงทะเบียนแล้ว",
  "lesson-booked": "จองสำเร็จ",
  "lesson-booking-failed": "จองไม่สำเร็จ ลองอีกครั้ง",
  "lesson-cancel-closed": "ไม่พบรายการจอง",
  "lesson-cancel-failed": "ยกเลิกไม่สำเร็จ ลองอีกครั้ง",
  "lesson-cancelled": "ยกเลิกการจองแล้ว",
  "lesson-change-closed": "เปลี่ยนรอบไม่ได้แล้ว",
  "lesson-change-failed": "เปลี่ยนรอบไม่สำเร็จ ลองอีกครั้ง",
  "lesson-changed": "เปลี่ยนรอบแล้ว",
  "lesson-closed": "รอบนี้ปิดรับแล้ว",
  "lesson-full": "รอบนี้เต็มแล้ว",
  "lesson-late-cancelled": "ยกเลิกแล้ว (เลยกำหนด ไม่คืนเครดิต)",
  "lesson-no-credit": "เครดิตเรียนไม่พอ ซื้อแพ็กเกจก่อนจอง",
  "lesson-no-show-blocked": "ขาดเรียนเกินกำหนด งดจองชั่วคราว",
  "lesson-offer-expired": "หมดเวลายืนยันที่ว่างแล้ว",
  "lesson-offer-gone": "รายการนี้ไม่ได้รอการยืนยันแล้ว",
  "lesson-priority-window": "ช่วงนี้เปิดให้พนักงาน กฟภ. จองก่อน",
  "lesson-week-limit": "จองครบจำนวนต่อสัปดาห์แล้ว",
  "lesson-use-change": "มีรอบของคอร์สนี้ในวันเดียวกันแล้ว",
  "member-not-approved": "รอผู้ดูแลอนุมัติก่อนใช้งาน",
  "pending-review": "ส่งข้อมูลแล้ว รอผู้ดูแลตรวจสอบ",
  "profile-approved": "ยืนยันตัวตนสำเร็จ ใช้งานได้ทันที",
  "profile-saved": "บันทึกข้อมูลแล้ว",
  registered: "สมัครกิจกรรมแล้ว",
  "registered-payment-required": "สมัครแล้ว แนบสลิปโอนเงินในหัวข้อ “สิ่งที่ต้องทำ”",
  "module-disabled": "ส่วนนี้ยังไม่เปิดให้บริการ ติดตามประกาศจากชมรม",
  "notifications-read": "อ่านการแจ้งเตือนทั้งหมดแล้ว",
  "registration-waitlisted": "กิจกรรมเต็มแล้ว คุณอยู่ในคิวสำรอง มีที่ว่างจะเลื่อนให้และแจ้งให้ทราบ",
  "payment-proof-closed": "รายการนี้แนบสลิปไม่ได้แล้ว",
  "payment-proof-approved": "ตรวจสลิปผ่านแล้ว ชำระเรียบร้อย",
  "payment-proof-duplicate": "สลิปนี้เคยใช้ชำระรายการอื่นแล้ว แนบสลิปของการโอนครั้งนี้",
  "payment-proof-invalid": "ไฟล์ต้องเป็นรูป JPG, PNG, WebP หรือ PDF",
  "payment-proof-too-large": "ไฟล์ใหญ่เกิน 10 MB",
  "payment-proof-save-failed": "บันทึกสลิปไม่สำเร็จ ลองอีกครั้ง",
  "payment-proof-submitted": "ส่งสลิปแล้ว รอผู้ดูแลตรวจสอบ",
  "payment-proof-upload-failed": "อัปโหลดไม่สำเร็จ ลองอีกครั้ง",
  "registration-cancel-closed": "รายการนี้ยกเลิกเองไม่ได้แล้ว ติดต่อเจ้าหน้าที่ชมรม",
  "registration-cancel-failed": "ยกเลิกไม่สำเร็จ ลองอีกครั้ง",
  "registration-cancel-locked": "ส่งสลิปแล้ว ติดต่อเจ้าหน้าที่เพื่อยกเลิก",
  "registration-cancelled": "ยกเลิกการสมัครแล้ว",
  "registration-closed": "กิจกรรมนี้ปิดรับสมัครแล้ว",
  "registration-failed": "สมัครไม่สำเร็จ ลองอีกครั้ง",
  "registration-full": "กิจกรรมนี้เต็มแล้ว",
  "entry-not-open": "ยังไม่ถึงเวลาเปิดรับสมัคร",
  "use-entry-form": "กิจกรรมนี้ต้องกรอกใบสมัคร กด “กรอกใบสมัคร” ที่หัวข้อกิจกรรมออกรอบ",
  "handicap-failed": "บันทึก Handicap Index ทางการไม่สำเร็จ ลองอีกครั้ง",
  "handicap-invalid": "Handicap Index ต้องอยู่ระหว่าง +10 ถึง 54",
  "handicap-saved": "บันทึก Handicap Index ทางการแล้ว",
  "score-confirm-closed": "การแข่งขันนี้ปิดแล้ว ยืนยันการ์ดไม่ได้",
  "score-confirm-denied": "ยืนยันการ์ดใบนี้ไม่ได้ ยืนยันได้เฉพาะการ์ดของตัวเองหรือของคนในก๊วน",
  "score-confirm-failed": "ยืนยันสกอร์ไม่สำเร็จ ลองอีกครั้ง",
  "score-confirm-player-first": "รอเจ้าของการ์ดยืนยันก่อน แล้ว marker จึงยืนยันได้",
  "score-confirm-superseded": "การ์ดนี้มีการแก้ไขแล้ว ตรวจการ์ดใบใหม่อีกครั้ง",
  "score-confirmed": "ยืนยันสกอร์แล้ว รอ marker ในก๊วนยืนยันอีกคน",
  "score-marked": "ยืนยันในฐานะ marker แล้ว",
  "score-verified": "ยืนยันครบแล้ว สกอร์นำไปจัดอันดับแล้ว",
};

const skillLevelLabels: Record<string, string> = {
  advanced: "ชำนาญ",
  beginner: "เริ่มต้น",
  intermediate: "ปานกลาง",
};

const sampleOpenEvents = [
  {
    capacity: 72,
    entry_close_at: null,
    entry_mode: "member",
    entry_open_at: null,
    entry_slug: null,
    event_date: "2026-08-15",
    id: "sample-event-1",
    member_price: 2200,
    name: "ออกรอบประจำเดือน PEAGC",
    target_bureaus: [],
    target_departments: [],
    target_divisions: [],
    target_sections: [],
    target_work_lines: [],
    tee_off_time: "11:30",
    venue: "สนามกอล์ฟรอยัล",
  },
];

const samplePlayed: MyEvent[] = [
  {
    date: "2026-06-20",
    id: "sample-score-1",
    name: "ออกรอบกระชับมิตร PEAGC",
    score: { flight: "B", gross: 88, net: 73.8, points: 34, rank: 6, status: "published" },
    signedUpAt: "2026-06-02T03:00:00Z",
    venue: "สนามกอล์ฟกรุงเทพ",
  },
  {
    date: "2026-05-18",
    id: "sample-score-2",
    name: "ออกรอบประจำเดือน PEAGC",
    score: { flight: "B", gross: 91, net: 76.5, points: 31, rank: 11, status: "verified" },
    signedUpAt: "2026-05-04T03:00:00Z",
    venue: "สนามกอล์ฟรอยัล",
  },
].map((played) => ({
  ahead: false,
  cancel: null,
  checkedInAt: null,
  division: null,
  eventId: played.id,
  fee: 2200,
  group: null,
  onForm: false,
  owesSlip: false,
  pay: "accepted",
  reason: null,
  selection: null,
  situation: "results",
  status: "checked_in",
  teeOff: null,
  type: "golf_round",
  ...played,
}));

function firstRelated<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeTarget(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase();
}

function matchesTargetList(
  targets: string[] | null | undefined,
  memberValue: string | null | undefined,
) {
  if (!targets?.length) {
    return true;
  }

  const normalizedMemberValue = normalizeTarget(memberValue);

  return targets.some((target) => normalizeTarget(target) === normalizedMemberValue);
}

function isVisibleForMember<
  T extends {
    target_bureaus?: string[] | null;
    target_departments?: string[] | null;
    target_divisions?: string[] | null;
    target_sections?: string[] | null;
    target_work_lines?: string[] | null;
  },
>(
  item: T,
  member:
    | {
        bureau?: string | null;
        department?: string | null;
        division?: string | null;
        section?: string | null;
        work_line?: string | null;
      }
    | null
    | undefined,
) {
  return (
    matchesTargetList(item.target_work_lines, member?.work_line) &&
    matchesTargetList(item.target_bureaus, member?.bureau) &&
    matchesTargetList(item.target_divisions, member?.division) &&
    matchesTargetList(item.target_departments, member?.department) &&
    matchesTargetList(item.target_sections, member?.section)
  );
}

const scoreStatusLabels: Record<string, string> = {
  draft: "ร่างคะแนน",
  published: "ประกาศผลแล้ว",
  submitted: "ส่งคะแนนแล้ว",
  verified: "ตรวจแล้ว",
};

/** Rounds under "สกอร์และผลการแข่งขัน"; the older ones stand in "ประวัติการสมัคร". */
const SCORES_SHOWN = 5;

type HoleScore = { hole_number: number; par: number | null; strokes: number | null };

function HoleTable({ scores }: { scores: HoleScore[] }) {
  const byHole = new Map(scores.map((score) => [score.hole_number, score]));
  const holes = Array.from({ length: 18 }, (_, index) => index + 1);
  const rowHead = "px-2 py-2 text-left text-xs font-medium text-ink-subtle";
  return (
    <div className="mt-3 overflow-x-auto rounded-md border border-line">
      <table className="w-full min-w-[720px] text-center text-sm tabular-nums">
        <caption className="sr-only">สกอร์รายหลุม</caption>
        <thead>
          <tr className="border-b border-line">
            <th className={rowHead} scope="row">
              หลุม
            </th>
            {holes.map((hole) => (
              <th className="border-l border-line px-1 py-2 text-xs font-medium text-ink-subtle" key={hole} scope="col">
                {hole}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-line">
            <th className={rowHead} scope="row">
              พาร์
            </th>
            {holes.map((hole) => (
              <td className="border-l border-line px-1 py-2 text-ink-muted" key={hole}>
                {byHole.get(hole)?.par ?? ""}
              </td>
            ))}
          </tr>
          <tr>
            <th className={rowHead} scope="row">
              สกอร์
            </th>
            {holes.map((hole) => (
              <td className="border-l border-line px-1 py-2 font-semibold text-ink" key={hole}>
                {byHole.get(hole)?.strokes ?? ""}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** One round played; `children`: its holes. */
function ScoreItem({ children, event, query }: { children: React.ReactNode; event: MyEvent; query: string }) {
  const { score } = event;
  if (!score) return null;
  const { href, label } = myEventLink(event);
  const figures: [string, number | string | null][] = [
    ["สกอร์รวม (Gross)", score.gross],
    ["สกอร์สุทธิ (Net)", score.net],
    ["สเตเบิลฟอร์ด", score.points],
    [score.flight === event.division ? "ประเภท" : "ไฟลท์", score.flight],
    [rankLabel(event), score.rank],
  ];
  return (
    <li className="rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{event.name}</p>
          <p className="mt-0.5 text-sm text-ink-muted">
            {formatThaiDateShort(event.date)} · {event.venue || NO_VENUE}
          </p>
        </div>
        <StatusBadge kind="score" status={score.status}>
          {scoreStatusLabels[score.status] ?? score.status}
        </StatusBadge>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
        {figures.map(([figure, value]) =>
          value === null ? null : (
            <div className="min-w-0 rounded-md bg-canvas px-3 py-2" key={figure}>
              <dt className="text-xs font-medium text-ink-subtle">{figure}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-ink">{value}</dd>
            </div>
          ),
        )}
      </dl>
      {children}
      <Link className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href={href + query}>
        {label}
        <span className="sr-only"> {event.name}</span>
      </Link>
    </li>
  );
}

/** "17:00:00", "18:30:00" → "17:00–18:30 น.". */
function formatTimeRange(start: string | null | undefined, end: string | null | undefined) {
  if (!start) return UNSET;
  if (!end) return formatThaiTime(start);
  return `${formatThaiTime(start).replace(/ น\.$/, "")}–${formatThaiTime(end)}`;
}

/** A lesson is still ahead until it ends (Bangkok wall clock). */
function lessonNotOver(date: string | null | undefined, endTime: string | null | undefined) {
  return Boolean(date) && lessonStartAt(date as string, endTime || "23:59").getTime() > Date.now();
}

function isPastCancelCutoff(deadline: Date) {
  return Date.now() > deadline.getTime();
}

/** One timestamp per request (server component). */
function requestTime() {
  return Date.now();
}

/** The member's home page. `access` is the member's own, or built for them when staff look at it (`viewer`). */
export async function MemberHome({
  access,
  params,
  viewer = null,
}: {
  access: AccessContext;
  params: { rank?: string; status?: string };
  viewer?: MemberHomeViewer | null;
}) {
  const supabase = access.isBypass ? null : await createClient();
  const { data: member } = supabase
    ? await supabase
        .from("members")
        .select(
          "id, club_id, member_code, avatar_url, title_prefix, first_name, last_name, full_name, nickname, employee_code, position, work_line, bureau, division, department, section, affiliation, handicap, organization, skill_level, status, joined_at, association_member_code, association_member_type, association_membership_status, lesson_announcement_ack_version",
        )
        .eq(viewer ? "id" : "user_id", viewer ? viewer.memberId : access.userId)
        .maybeSingle()
    : { data: null };
  const demoMember =
    access.isBypass && params.status === "pending-review"
      ? {
          avatar_url: null,
          affiliation: "PEA",
          association_member_code: "PEA-GC-0001",
          association_member_type: "สามัญ",
          association_membership_status: "active",
          club_id: null as string | null,
          department: "กองบริการ",
          joined_at: "2026-07-01",
          lesson_announcement_ack_version: 0,
          employee_code: "497901",
          member_code: "PEAGC-0001",
          position: "วิศวกร",
          work_line: "สายงานบริการ",
          bureau: "สำนักงานใหญ่",
          division: "ฝ่ายบริการ",
          section: "แผนกบริการ",
          title_prefix: "นาย",
          first_name: "สมาชิก",
          last_name: "ทดลอง",
          full_name: "สมาชิกทดลอง",
          handicap: 14.2,
          id: "demo-member",
          nickname: "Demo",
          organization: "PEA",
          skill_level: "intermediate",
          status: "pending_verification",
        }
      : null;
  const currentMember = member ?? demoMember;
  // One name everywhere: the member's full name (the same name admins see).
  const displayName = currentMember?.full_name || access.displayName;
  const query = access.isBypass ? "?bypass=member" : "";
  const profileHref = `/profile${query}`;
  const lessonsHref = `/member/lessons${query}`;
  const isPending = currentMember?.status === "pending_verification";
  const isActive = currentMember?.status === "active";
  // Not in the preview, nor when staff look at someone else's page.
  const ownUserId = access.isBypass || viewer ? null : access.userId;
  const inReview = member?.status === "pending_verification" || member?.status === "archived";
  const [{ data: reviewRow }, modules, roles] = await Promise.all([
    // Read apart from the member row so the page still opens on a database without these columns.
    supabase && member && inReview
      ? supabase.from("members").select("status_reason, applicant_message, review_returned_at").eq("id", member.id).maybeSingle()
      : { data: null },
    // Admin on/off switches per module (see /admin/settings). Demo mode shows everything.
    supabase ? getClubModules(supabase, currentMember?.club_id) : ({ events: true, lessons: true, news: true, scores: true } satisfies ModuleState),
    ownUserId ? getSessionRoles(ownUserId) : [],
  ]);
  // Staff sent the application back for changes, or turned it down: say so with their reason.
  const review = {
    message: (reviewRow?.applicant_message as string | null | undefined) ?? null,
    rejected: member?.status === "archived" && reviewRow?.status_reason === "application_rejected",
    returned: isPending && Boolean(reviewRow?.review_returned_at),
  };
  const nothingOpen = !Object.values(modules).some(Boolean);
  // แจ้งเตือนบนมือถือ: only for the member themselves, and only once the site has its push keys.
  const pushKey = ownUserId ? pushPublicKey() : null;
  const workHref = ownUserId ? staffHomeFor(roles.map((role) => role.role_key)) : null;

  if (!currentMember && !access.isBypass) {
    return (
      <AuthCard
        description="บัญชีนี้ยังไม่ได้สมัครสมาชิกชมรม กรอกรหัสพนักงานและเบอร์โทรเพื่อเริ่มใช้งาน"
        title="สมัครสมาชิก"
      >
        <Link className={`${buttonClass("primary", "lg")} mt-6 w-full`} href="/profile">
          <EditIcon className="size-4" aria-hidden="true" />
          กรอกข้อมูลสมาชิก
        </Link>
        <div className="mt-3 grid empty:hidden">
          <WorkLink href={workHref} />
        </div>
        <form action={signOut} className="mt-3">
          <button className={`${buttonClass("secondary", "lg")} w-full`} type="submit">
            <LogOut className="size-4" aria-hidden="true" /> ออกจากระบบ
          </button>
        </form>
      </AuthCard>
    );
  }
  // ---- data: two parallel batches instead of ~15 sequential round-trips ----
  type QueueRow = { booking_id: string; capacity: number; queue_position: number; slot_id: string; waitlist_capacity: number };
  const memberId = currentMember?.id;
  const clubId = currentMember?.club_id;
  const today = bangkokDate();
  // The learner's own course figures and class ratings; not when staff look at a member's page.
  const learnerJob = !viewer && supabase && memberId && isActive ? loadLearnerExtras(supabase) : Promise.resolve(undefined);
  const [
    { data: openEvents },
    { error: eventsError, events: myEvents },
    { data: lessonBookings },
    { data: packages },
    { data: lessonSettingsRow },
    { data: myQueue },
    { data: announcements },
    { data: awards },
    { data: notifications },
    myProjects,
  ] = await Promise.all([
    supabase
      ? !modules.events
        ? { data: [] }
        : supabase
            .from("events")
            .select("id, name, venue, event_date, tee_off_time, capacity, member_price, entry_mode, entry_slug, entry_open_at, entry_close_at, target_work_lines, target_bureaus, target_divisions, target_departments, target_sections")
            .eq("status", "open")
            .is("archived_at", null)
            .gte("event_date", today)
            .order("event_date", { ascending: true })
            .limit(10)
      : { data: sampleOpenEvents },
    supabase && memberId && (modules.events || modules.scores)
      ? loadMyEvents(supabase, memberId, !viewer || viewer.payments)
      : { error: null, events: supabase ? [] : samplePlayed },
    supabase && memberId && modules.lessons
      ? supabase
          .from("lesson_bookings")
          .select(
            "id, slot_id, status, booked_at, lesson_slots(program_id, title, coach_name, lesson_date, start_time, end_time, venue, status, capacity, allow_member_reschedule, lesson_programs(name, coach_name))",
          )
          .eq("member_id", memberId)
          .not("status", "in", "(cancelled,late_cancelled,closed)")
          .order("booked_at", { ascending: false })
          .limit(100)
      : { data: [] },
    supabase && memberId && modules.lessons
      ? supabase
          .from("lesson_enrollment_balances")
          .select("enrollment_id, package_name, credits_total, credits_used, status, expires_at, created_at")
          .eq("member_id", memberId)
          .order("created_at", { ascending: false })
          .limit(50)
      : { data: [] },
    supabase && clubId
      ? supabase
          .from("lesson_booking_settings")
          .select("booking_open_at, booking_close_at, max_bookings_per_member, cancel_cutoff_hours, announcement_title, announcement_body, announcement_version")
          .eq("club_id", clubId)
          .maybeSingle()
      : { data: null },
    viewer ? { data: viewer.data.queue as QueueRow[] } : supabase && memberId && modules.lessons ? supabase.rpc("my_lesson_bookings") : { data: [] as QueueRow[] },
    supabase && clubId && modules.news
      ? supabase.from("club_announcements").select("id, title, summary, category, published_at, is_pinned").eq("club_id", clubId).eq("status", "published").order("is_pinned", { ascending: false }).order("published_at", { ascending: false }).limit(4)
      : { data: [] },
    supabase && memberId && modules.scores
      ? supabase.from("member_awards").select("id, title, award_type, awarded_at, note, events(name)").eq("member_id", memberId).order("awarded_at", { ascending: false }).limit(8)
      : { data: [] },
    supabase && memberId
      ? supabase
          .from("member_notifications")
          .select("id, subject, body, created_at, read_at, metadata")
          .eq("member_id", memberId)
          .order("created_at", { ascending: false })
          .limit(8)
      : { data: access.isBypass ? sampleMemberNotifications(today) : [] },
    // Seats from a sign-up project are already theirs, so they show even while booking is closed.
    viewer ? withBoards(myProjectsOf(viewer.data.projects, requestTime()), viewer.data.boards) : supabase && memberId && isActive ? loadMyProjects(supabase) : access.isBypass ? sampleMyProjects(requestTime()) : [],
  ]);

  logDbError("member.events", eventsError);
  const learner = (await learnerJob) ?? (access.isBypass ? sampleLearnerExtras(myProjects) : undefined);
  // Offered again only to somebody who gave up their place themselves, not to somebody turned down.
  const entered = new Set(myEvents.filter((event) => event.situation !== "withdrawn").map((event) => event.eventId));
  const openForMe: OpenEvent[] = (openEvents ?? []).filter(
    (event) => !entered.has(event.id) && (usesEntryForm(event.entry_mode) || isVisibleForMember(event, currentMember)),
  );
  const limited = openForMe.filter((event) => event.capacity).map((event) => event.id);
  const eventTodos = modules.events ? myEvents.filter(needsAction) : [];
  const scored = modules.scores ? myEvents.filter((event) => event.score).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const latestScored = scored[0];

  // Second batch: queries that depend on the first.
  const [{ data: seatCounts }, { data: holeScores }, paymentSettings] = await Promise.all([
    supabase && limited.length ? supabase.rpc("event_seat_counts", { p_event_ids: limited }) : { data: [] },
    // only the round that is displayed, not every hole the member ever played
    supabase && memberId && latestScored
      ? supabase.from("golf_hole_scores").select("hole_number, par, strokes").eq("member_id", memberId).eq("event_registration_id", latestScored.id).order("hole_number")
      : { data: [] },
    // The slip of an entry made on the form goes through that entry's own page.
    supabase && eventTodos.some((event) => event.owesSlip && !event.onForm) ? loadPaymentSettings(supabase, clubId) : null,
  ]);

  const lessonSettings: LessonBookingSettings = lessonSettingsRow
    ? { ...defaultLessonBookingSettings, ...lessonSettingsRow }
    : access.isBypass
      ? { ...defaultLessonBookingSettings, booking_open_at: "2026-01-01T00:00:00.000Z" }
      : { ...defaultLessonBookingSettings, booking_open_at: null };
  const queueByBooking = new Map<string, number>(
    ((myQueue ?? []) as QueueRow[]).map((item) => [item.booking_id, item.queue_position]),
  );
  const mustAckAnnouncement =
    !access.isBypass && needsAnnouncementAck(lessonSettings, currentMember?.lesson_announcement_ack_version);
  const canRegister = !access.isBypass && currentMember?.status === "active";
  const unreadCount = notifications?.filter((item) => !item.read_at).length ?? 0;

  // ---- the member's own lessons and events ----
  const myLessons = (lessonBookings ?? []).flatMap((booking) => {
    const slot = firstRelated(booking.lesson_slots);
    if (!slot) return [];
    const position = queueByBooking.get(booking.id);
    return [
      {
        booking,
        position,
        program: firstRelated(slot.lesson_programs),
        slot,
        // Booked, but behind the last seat: on the waitlist.
        waitlisted:
          booking.status === "waitlist" ||
          booking.status === "offered" ||
          (booking.status === "booked" && position !== undefined && position > slot.capacity),
      },
    ];
  });
  type MyLesson = (typeof myLessons)[number];
  const lessonIsAhead = (item: MyLesson) =>
    ["booked", "waitlist", "offered"].includes(item.booking.status) &&
    item.slot.status !== "cancelled" &&
    lessonNotOver(item.slot.lesson_date, item.slot.end_time);
  const lessonTime = (item: MyLesson) => `${item.slot.lesson_date} ${item.slot.start_time}`;
  const nextLesson = myLessons.filter((item) => lessonIsAhead(item) && !item.waitlisted).sort((a, b) => lessonTime(a).localeCompare(lessonTime(b)))[0];
  // Seats offered from the waitlist (lessons v2) wait for the member's yes: a to-do item.
  const lessonOffers = modules.lessons ? myLessons.filter((item) => item.booking.status === "offered" && lessonIsAhead(item)) : [];

  const eventTime = (event: MyEvent) => `${event.date} ${event.group?.teeTime ?? event.teeOff ?? ""}`;
  const eventsAhead = modules.events ? myEvents.filter((event) => event.ahead).sort((a, b) => eventTime(a).localeCompare(eventTime(b))) : [];
  // What the person has to do themselves comes first, then by date.
  const mine = [...eventsAhead.filter(needsAction), ...eventsAhead.filter((event) => !needsAction(event))];
  const nextEvent = eventsAhead.find((event) => !["event_cancelled", "rejected", "waitlist"].includes(event.situation));

  const history = signupHistory({
    bookings: myLessons.map(({ booking, program, slot }) => ({ bookedAt: booking.booked_at, course: program?.name ?? slot.title, date: slot.lesson_date, status: booking.status })),
    events: myEvents,
    packages: packages ?? [],
    projects: myProjects.map((project) => {
      const { absent, came, finished, required } = courseSummary(project, learner?.progress[project.bookingId]);
      return { absent, came, finished, id: project.bookingId, required, signedUpAt: null, startsAt: project.lessons[0]?.startsAt ?? null, title: project.title };
    }),
    query,
    today,
  });

  // ---- สิ่งที่ต้องทำ ----
  const needsProfile = !access.isBypass && !access.isProfileComplete;
  const blockedOther = !access.isBypass && Boolean(currentMember) && !isActive && !isPending;
  const needsAck = modules.lessons && mustAckAnnouncement;
  const todoCount =
    eventTodos.length +
    [isPending, blockedOther, needsProfile, needsAck, lessonOffers.length > 0, unreadCount > 0].filter(Boolean).length;
  // Activation steps: only shown until the member is active.
  const showPipeline = !isActive;
  const memberPipeline = [
    { done: true, label: "บัญชี" },
    { done: Boolean(currentMember), label: "ประวัติ" },
    { done: isActive, label: isPending ? "รอตรวจสอบ" : "ยืนยันตัวตน" },
    { done: isActive, label: "พร้อมใช้งาน" },
  ];
  const currentStep = memberPipeline.findIndex((step) => !step.done);

  // ---- นัดครั้งถัดไป: the next lesson and the next event, soonest first ----
  const nextItems: { key: string; node: React.ReactNode; sortKey: string }[] = [];
  if (nextLesson) {
    const { booking, program, slot } = nextLesson;
    const deadline = cancelDeadline(slot.lesson_date, slot.start_time, lessonSettings.cancel_cutoff_hours);
    const cancelLocked = isPastCancelCutoff(deadline);
    const coach = slot.coach_name ?? program?.coach_name ?? null;
    const canMove = modules.lessons && canRegister && slot.allow_member_reschedule !== false;
    const timeRange = formatTimeRange(slot.start_time, slot.end_time);
    nextItems.push({
      key: `lesson-${booking.id}`,
      sortKey: `${slot.lesson_date} ${slot.start_time}`,
      node: (
        <>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="flex min-w-0 items-start gap-1.5 text-sm font-medium text-ink-muted">
              <LessonsIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {[program?.name, slot.title].filter(Boolean).join(" · ") || "คลาสเรียน"}
            </p>
            <StatusBadge kind="booking" status="booked">ได้ที่นั่งแล้ว</StatusBadge>
          </div>
          <p className="mt-2 text-h3 font-semibold text-ink">{formatThaiDateLong(slot.lesson_date)}</p>
          <p className="text-h3 font-semibold tabular-nums text-brand-600">{timeRange}</p>
          <div className="mt-2 grid gap-1 text-base text-ink-muted">
            <Meta icon={MapPin} label="สถานที่">{slot.venue || NO_VENUE}</Meta>
            {coach ? <Meta icon={CoachIcon}>ผู้สอน {coach}</Meta> : null}
          </div>
          {canMove || !cancelLocked ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {canMove ? (
                <a className={`${buttonClass("secondary", "lg")} flex-1 sm:flex-none`} href={`/member/lessons?move=${booking.id}#slots`}>
                  <RescheduleIcon className="size-4" aria-hidden="true" />
                  เปลี่ยนรอบ
                </a>
              ) : null}
              {cancelLocked ? null : (
                <form action={cancelLessonBooking} className="flex-1 sm:flex-none">
                  <input name="bookingId" type="hidden" value={booking.id} />
                  <ConfirmSubmitButton
                    className={`${buttonClass("danger", "lg")} w-full`}
                    confirmLabel="ยกเลิกการจอง"
                    message={`ยกเลิกรอบเรียน ${formatThaiDateShort(slot.lesson_date)} ${timeRange} ใช่หรือไม่`}
                    title="ยกเลิกการจองรอบเรียน"
                  >
                    ยกเลิกการจอง
                  </ConfirmSubmitButton>
                </form>
              )}
            </div>
          ) : null}
          <p className="mt-2 text-sm text-ink-subtle">
            {cancelLocked
              ? "เลยกำหนดยกเลิกแล้ว ถ้ามาไม่ได้ให้แจ้งผู้ดูแล"
              : `ยกเลิกได้ถึง ${formatThaiDateTime(deadline.toISOString())}`}
          </p>
        </>
      ),
    });
  }
  if (nextEvent) {
    nextItems.push({ key: `event-${nextEvent.id}`, node: <NextEvent event={nextEvent} query={query} />, sortKey: eventTime(nextEvent) });
  }
  nextItems.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const nextEmptyText = modules.lessons && modules.events
    ? "ยังไม่มีรอบเรียนหรือกิจกรรมที่จองไว้"
    : modules.lessons
      ? "ยังไม่มีรอบเรียนที่จองไว้"
      : "ยังไม่มีกิจกรรมที่สมัครไว้";

  // Known values are shown; missing ones the member can fill in themselves are named once, above the button.
  const details = [
    { label: "แต้มต่อ", own: true, value: currentMember?.handicap == null ? "" : String(currentMember.handicap) },
    { label: "ระดับฝีมือ", own: true, value: skillLevelLabels[currentMember?.skill_level ?? ""] ?? "" },
    { label: "หน่วยงาน", own: true, value: currentMember?.department || currentMember?.organization || "" },
    { label: "ตำแหน่ง", own: false, value: currentMember?.position || currentMember?.affiliation || "" },
  ];
  const missing = details.filter((item) => item.own && !item.value).map((item) => item.label);
  const todoLink = `${buttonClass("secondary", "md")} mt-3`;

  return (
    <main className="min-h-screen bg-canvas px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 text-ink sm:px-6 lg:pb-10 lg:pt-8">
      <div className="mx-auto grid w-full max-w-7xl gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-6">
        <div className="grid min-w-0 gap-5">
          <div className="grid gap-4" id="top">
            <header className="flex items-center gap-3">
              <a className="skip-link" href="#member-content">ข้ามไปยังเนื้อหา</a>
              <ClubCrest priority size={44} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-subtle">{CLUB_NAME}</p>
                <h1 className="text-h2 font-semibold text-brand-600 sm:text-display">สวัสดี {displayName}</h1>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2 self-start">
                <EnvBadge />
                {/* From xl up the button sits at the top of "ข้อมูลของฉัน" instead. */}
                {viewer ? null : <SignOutButton className="xl:hidden" />}
              </div>
            </header>
            <span className="sr-only" id="member-content" tabIndex={-1} />
            <WorkLink href={workHref} />

            {/* "ส่งใบสมัครแล้ว" on sign-in would contradict "ขอให้แก้ไข" below. */}
            {params.status && statusMessages[params.status] && !(review.returned && params.status === "pending-review") ? (
              <StatusBanner floating tone={toneForStatus(params.status)}>
                {statusMessages[params.status]}
                {params.rank && /^\d+$/.test(params.rank) ? ` (สำรองลำดับ ${params.rank})` : ""}
              </StatusBanner>
            ) : null}

            {access.isBypass ? (
              <StatusBanner tone="warning">โหมดทดลอง ข้อมูลในหน้านี้เป็นตัวอย่าง</StatusBanner>
            ) : null}

            {eventsError ? (
              <StatusBanner title="โหลดรายการที่สมัครไว้ไม่สำเร็จ" tone="error">
                ข้อมูลการสมัครและสลิปยังอยู่ครบ โหลดหน้านี้ใหม่อีกครั้ง
              </StatusBanner>
            ) : null}

            {modules.events && memberId && !access.isBypass && !viewer ? <MemberLiveScoringPrompt /> : null}

            <MemberProjectLessons bypass={access.isBypass} learner={learner} projects={myProjects} />

            {nothingOpen && !myProjects.length ? (
              <div className={memberCard}>
                <p className="text-h3 font-semibold text-ink">ยังไม่เปิดจองเรียนและสมัครกิจกรรม</p>
                <p className="mt-1 text-sm text-ink-muted">ชมรมกำลังเตรียมข้อมูล ติดตามประกาศจากชมรม</p>
              </div>
            ) : null}

            {/* A learner of a project already sees their next class above: no empty "next" card as well. */}
            {(modules.lessons || modules.events) && (nextItems.length || !myProjects.length) ? (
              <MemberSection icon={CalendarIcon} id="next-session" title="นัดครั้งถัดไป">
                {nextItems.length ? (
                  <ul className="divide-y divide-line">
                    {nextItems.map((item) => (
                      <li className="py-4 first:pt-0 last:pb-0" key={item.key}>
                        {item.node}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-base text-ink-muted">
                    {nextEmptyText}{" "}
                    <a
                      className="font-semibold text-brand-600 underline underline-offset-4"
                      href={modules.lessons ? lessonsHref : "#events"}
                    >
                      {modules.lessons ? "ดูรอบเรียนที่เปิดจอง" : "ดูกิจกรรมที่เปิดรับสมัคร"}
                    </a>
                  </p>
                )}
              </MemberSection>
            ) : null}

            {showPipeline || todoCount ? (
              <MemberSection
                description={todoCount ? `${todoCount} รายการ` : undefined}
                icon={ListTodo}
                id="todo"
                title="สิ่งที่ต้องทำ"
              >
                {showPipeline ? (
                  <ol aria-label="ขั้นตอนเปิดใช้งานสมาชิก" className={`grid grid-cols-4 gap-1 rounded-lg bg-canvas p-3 ${todoCount ? "mb-4" : ""}`}>
                    {memberPipeline.map((step, index) => {
                      const current = index === currentStep;
                      return (
                        <li
                          aria-current={current ? "step" : undefined}
                          className="flex flex-col items-center gap-1.5 text-center"
                          key={step.label}
                        >
                          <span
                            className={`flex size-8 items-center justify-center rounded-full text-sm font-semibold ${
                              step.done
                                ? "bg-brand-600 text-white"
                                : current
                                  ? "border-2 border-gold-500 bg-white text-gold-ink"
                                  : "border-2 border-line bg-white text-ink-subtle"
                            }`}
                          >
                            {step.done ? <Check className="size-4" aria-hidden="true" /> : index + 1}
                          </span>
                          <span className={`text-xs ${step.done || current ? "font-semibold text-ink" : "font-medium text-ink-subtle"}`}>
                            {step.label}
                            {step.done ? <span className="sr-only"> (เสร็จแล้ว)</span> : null}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ) : null}

                {todoCount ? (
                  <ul className="divide-y divide-line">
                    {review.returned ? (
                      <TodoItem icon={ShieldAlert} title="เจ้าหน้าที่ขอให้แก้ไขใบสมัคร">
                        {review.message ? <p className="font-semibold text-ink">{review.message}</p> : null}
                        <p>แก้ข้อมูลแล้วกดบันทึก ระบบจะส่งให้ตรวจอีกครั้ง</p>
                        <Link className={todoLink} href={profileHref}>
                          แก้ไขใบสมัคร
                        </Link>
                      </TodoItem>
                    ) : isPending ? (
                      <TodoItem icon={ShieldAlert} title="รอผู้ดูแลตรวจสอบข้อมูลสมาชิก">
                        <p>ตรวจแล้วจึงจองเรียนและสมัครกิจกรรมได้ อนุมัติแล้วจะแจ้งทางอีเมล</p>
                        <p>การแข่งขันและคอร์สที่เคยสมัครด้วยรหัสพนักงานและชื่อเดียวกัน จะเข้ามาในบัญชีนี้เองหลังอนุมัติ</p>
                        <Link className={todoLink} href={profileHref}>
                          ตรวจข้อมูลของฉัน
                        </Link>
                      </TodoItem>
                    ) : null}
                    {review.rejected ? (
                      <TodoItem icon={ShieldAlert} title="ใบสมัครไม่ผ่านการอนุมัติ">
                        {review.message ? <p>เหตุผล: {review.message}</p> : null}
                        <p>หากข้อมูลไม่ถูกต้อง กรุณาติดต่อเจ้าหน้าที่ชมรมเพื่อขอตรวจอีกครั้ง</p>
                        <p>ระบบจะลบข้อมูลส่วนตัวของใบสมัครนี้เมื่อครบ 90 วันหลังแจ้งผล</p>
                      </TodoItem>
                    ) : blockedOther ? (
                      <TodoItem icon={ShieldAlert} title="บัญชียังจองเรียนและสมัครกิจกรรมไม่ได้">
                        ติดต่อผู้ดูแลชมรมเพื่อเปิดใช้งาน
                      </TodoItem>
                    ) : null}
                    {needsProfile ? (
                      <TodoItem icon={EditIcon} title="กรอกข้อมูลส่วนตัวให้ครบ">
                        <p>ต้องมีชื่อและเบอร์โทรก่อนสมัครกิจกรรม</p>
                        <Link className={todoLink} href={profileHref}>
                          กรอกข้อมูล
                        </Link>
                      </TodoItem>
                    ) : null}
                    {needsAck ? (
                      <TodoItem icon={LessonsIcon} title="อ่านประกาศคลาสเรียน">
                        <p>กดรับทราบก่อนจองรอบเรียน</p>
                        <a className={todoLink} href={`${lessonsHref}#slots`}>
                          อ่านประกาศ
                        </a>
                      </TodoItem>
                    ) : null}
                    {lessonOffers.length ? (
                      <TodoItem icon={WaitlistIcon} title={`มีที่ว่างรอคุณยืนยัน ${lessonOffers.length} รอบ`}>
                        <p>ยืนยันก่อนหมดเวลา ไม่อย่างนั้นที่นั่งจะส่งต่อให้คนถัดไป</p>
                        <a className={todoLink} href="#lessons">
                          ไปยืนยัน
                        </a>
                      </TodoItem>
                    ) : null}
                    <EventTodos events={eventTodos} paymentSettings={paymentSettings} />
                    {unreadCount ? (
                      <TodoItem icon={NotificationsIcon} title={`แจ้งเตือนใหม่ ${unreadCount} รายการ`}>
                        <a className={todoLink} href="#inbox">
                          อ่านแจ้งเตือน
                        </a>
                      </TodoItem>
                    ) : null}
                  </ul>
                ) : null}
              </MemberSection>
            ) : null}
          </div>

          {modules.lessons ? (
            <LessonsMemberSummary
              announcementAckVersion={currentMember?.lesson_announcement_ack_version}
              canBook={canRegister}
              clubId={clubId}
              isBypass={access.isBypass}
              memberId={memberId}
              quietWhenEmpty={myProjects.length > 0}
              seen={viewer?.data}
            />
          ) : null}

          {modules.events ? (
            <MemberEventsSection
              canRegister={canRegister}
              mine={mine}
              open={openForMe}
              preview={access.isBypass}
              query={query}
              seats={(seatCounts ?? []) as SeatCount[]}
            />
          ) : null}

          {history.length ? (
            <MemberSection icon={EnrollIcon} id="sign-ups" title="ประวัติการสมัคร">
              <SignupHistory rows={history} />
            </MemberSection>
          ) : null}

          {modules.news && announcements?.length ? (
            <MemberSection icon={NewsIcon} id="news" title="ข่าวจากชมรม">
              <ul className="divide-y divide-line">
                {announcements.slice(0, 2).map((news) => (
                  <li className="py-3 first:pt-0 last:pb-0" key={news.id}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-subtle">
                      {news.is_pinned ? (
                        <span className="rounded-full bg-gold-500 px-2 font-medium text-gold-ink">ประกาศสำคัญ</span>
                      ) : null}
                      {news.category ? <span className="font-medium">{news.category}</span> : null}
                      <span>{formatThaiDateShort(news.published_at)}</span>
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-ink">{news.title}</h3>
                    {news.summary ? <p className="mt-1 line-clamp-3 text-sm text-ink-muted">{news.summary}</p> : null}
                  </li>
                ))}
              </ul>
            </MemberSection>
          ) : null}

          {modules.scores ? (
            <MemberSection icon={ScoresIcon} id="scores" title="สกอร์และผลการแข่งขัน">
              {modules.events && clubId && memberId && !access.isBypass && !viewer ? <MemberMeritLink clubId={clubId} /> : null}
              <EventsMemberScoreCards isBypass={access.isBypass} seen={viewer?.data.score_cards} />
              {scored.length ? (
                <ul className="grid gap-3">
                  {scored.slice(0, SCORES_SHOWN).map((event) => (
                    <ScoreItem event={event} key={event.id} query={query}>
                      {event === latestScored && holeScores?.length ? <HoleTable scores={holeScores} /> : null}
                    </ScoreItem>
                  ))}
                </ul>
              ) : (
                <EmptyNote>ยังไม่มีสกอร์ ผลจะขึ้นที่นี่หลังผู้ดูแลประกาศผล</EmptyNote>
              )}
              {scored.length > SCORES_SHOWN ? (
                <a className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href="#sign-ups">
                  รายการก่อนหน้านี้อยู่ในประวัติการสมัคร
                </a>
              ) : null}

              <div className="mt-6">
                <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
                  <AwardIcon className="size-4 text-gold-700" aria-hidden="true" />
                  รางวัล
                </h3>
                {awards?.length ? (
                  <ul className="mt-2 grid gap-3 sm:grid-cols-2">
                    {awards.map((award) => (
                      <li className="flex items-start gap-3 rounded-lg border border-line p-4" key={award.id}>
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gold-500 text-gold-ink">
                          <AwardIcon className="size-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{award.title}</p>
                          <p className="mt-0.5 text-sm text-ink-muted">{firstRelated(award.events)?.name ?? award.award_type}</p>
                          <p className="mt-1 text-xs text-ink-subtle">{formatThaiDate(award.awarded_at)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-ink-muted">ยังไม่มีรางวัล</p>
                )}
              </div>
              <EventsMemberHandicap clubId={clubId} isBypass={access.isBypass} manualHandicap={currentMember?.handicap} memberId={memberId} />
            </MemberSection>
          ) : null}

          <PointsMemberSection clubId={currentMember?.club_id} isBypass={access.isBypass} memberId={memberId} memberStatus={currentMember?.status} status={params.status} />
        </div>

        <aside aria-labelledby="me-title" className="grid min-w-0 content-start gap-4" id="me">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <h2 className="text-h2 font-semibold text-ink" id="me-title">
              ข้อมูลของฉัน
            </h2>
            {viewer ? null : <SignOutButton className="hidden xl:block" />}
          </div>
          <MembershipMemberCard displayName={displayName} isBypass={access.isBypass} member={currentMember} userId={access.userId} />

          <div className={memberCard}>
            {details.some((item) => item.value) ? (
              <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-3">
                {details.map((item) =>
                  item.value ? (
                    <div className="min-w-0" key={item.label}>
                      <dt className="text-xs font-medium text-ink-subtle">{item.label}</dt>
                      <dd className="mt-0.5 break-words font-semibold text-ink">{item.value}</dd>
                    </div>
                  ) : null,
                )}
              </dl>
            ) : null}
            {missing.length ? <p className="mb-3 text-sm text-ink-muted">ยังไม่ได้กรอก: {missing.join(" · ")}</p> : null}
            <Link className={`${buttonClass("secondary", "lg")} w-full`} href={profileHref}>
              <EditIcon className="size-4" aria-hidden="true" />
              {missing.length ? "เพิ่มข้อมูลส่วนตัว" : "แก้ไขข้อมูลส่วนตัว"}
            </Link>
          </div>

          {viewer && !viewer.payments ? null : <MemberPaymentHistory isBypass={access.isBypass} memberId={memberId} />}

          {notifications?.length || pushKey ? (
            <MemberSection
              action={
                unreadCount ? (
                  <form action={markNotificationsRead}>
                    <button className={buttonClass("ghost", "sm")} type="submit">
                      อ่านทั้งหมด
                    </button>
                  </form>
                ) : undefined
              }
              description={unreadCount ? `ใหม่ ${unreadCount} รายการ` : undefined}
              icon={NotificationsIcon}
              id="inbox"
              title="การแจ้งเตือน"
            >
              {pushKey ? (
                <div className="mb-3">
                  <PushToggle publicKey={pushKey} />
                </div>
              ) : null}
              {notifications?.length ? null : <p className="text-sm text-ink-muted">ยังไม่มีแจ้งเตือน</p>}
              <ul className="grid gap-2">
                {(notifications ?? []).map((item) => {
                  const link = noticeLink("metadata" in item ? item.metadata : null);
                  return (
                    <li
                      className={`rounded-lg px-3 py-2.5 ${item.read_at ? "bg-canvas" : "border-l-4 border-gold-500 bg-white ring-1 ring-inset ring-line"}`}
                      key={item.id}
                    >
                      <p className="text-sm font-semibold text-ink">
                        {item.read_at ? null : <span className="sr-only">ใหม่: </span>}
                        {item.subject}
                      </p>
                      <p className="mt-0.5 whitespace-pre-line text-sm text-ink-muted">{item.body}</p>
                      <p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-ink-subtle">
                        {formatThaiDateTime(item.created_at)}
                        {link ? (
                          <Link className="inline-flex min-h-11 items-center text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href={link}>
                            ดูรายละเอียด
                          </Link>
                        ) : null}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </MemberSection>
          ) : null}
        </aside>
      </div>

      {viewer ? null : (
        <MemberTabBar
          events={modules.events}
          hrefs={{ lessons: lessonsHref }}
          lessons={modules.lessons}
          scores={modules.scores}
          unread={unreadCount}
        />
      )}
    </main>
  );
}
