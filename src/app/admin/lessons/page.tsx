import Link from "next/link";
import { GraduationCap } from "lucide-react";

import {
  type CourseExtras,
  type LessonsBase,
  type LoadIssue,
  countAnnouncementAcks,
  loadClosures,
  loadCourseExtras,
  loadLessonsBase,
  loadRoster,
  loadSlot,
  loadSlotList,
  loadSlotsBetween,
} from "@/app/admin/lessons/data";
import { LessonsAdminCalendar, LessonsAdminClosureList, LessonsAdminSlotList } from "@/components/lessons-admin-calendar";
import { CoachRequestPanelNotice, LessonsAdminCoachRequests } from "@/components/lessons-admin-coach-requests";
import { LessonsAdminCoaches } from "@/components/lessons-admin-coaches";
import { LessonsAdminCourses, LessonsAdminPackages } from "@/components/lessons-admin-courses";
import { LessonsMemberBookingSwitch } from "@/components/lessons-member-booking-switch";
import { LessonsAdminDrawer } from "@/components/lessons-admin-dialog";
import { phaseDetail, phaseInfo } from "@/components/lessons-admin-fields";
import { LessonsAdminAnnouncement, LessonsAdminRules } from "@/components/lessons-admin-rules";
import { LessonsAdminSlotPanel } from "@/components/lessons-admin-slot-panel";
import { LessonsAdminGenerator } from "@/components/lessons-admin-generator";
import { LessonsAdminQuickAdd } from "@/components/lessons-admin-quick-add";
import { LessonsOpenHash } from "@/components/lessons-open-hash";
import { type BannerTone, LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonPrimary, buttonSecondary, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { defaultModuleState } from "@/lib/modules";
import { getClubModules } from "@/lib/modules-server";
import { hh69ApplicantName, hh69BangkokDate, hh69SchemaMissing } from "@/lib/hh69/admin";
import { Hh69AdminAutoRefresh } from "@/components/hh69/admin-auto-refresh";
import { Hh69ClassPanel } from "@/components/hh69/class-panel";
import { type ClassNote, loadClassNotes } from "@/lib/hh69/class-notes";
import { loadCoachRequests } from "@/lib/lessons/coach-request-load";
import { DayBoard, DayNav } from "@/components/hh69/day-board";
import { type DayClass, dayParam, sampleDay } from "@/lib/hh69/day-board";
import { loadDay } from "@/lib/hh69/day-board-load";
import type { Hh69ApplicantMember } from "@/lib/hh69/project-flow";
import { HH69_CHECKIN_MINUTES, hh69SessionResults } from "@/lib/hh69/session-plan";
import { classQrOpen } from "@/lib/hh69/class-checkin";
import { loadClassQrUrl } from "@/lib/hh69/class-checkin-load";
import { awayOn } from "@/lib/lessons/coach-away";
import { loadAwayOn } from "@/lib/lessons/coach-away-load";
import { Hh69ProjectClassForm } from "@/components/hh69/admin-project-class";
import { Hh69ScheduleNotice, Hh69WaitNotice } from "@/components/hh69/admin-schedule-notice";
import { type Hh69ClassProject, hh69ClassProject, hh69LoadApplicantMembers, hh69LoadBookings, hh69LoadClassProject, hh69LoadCohorts, hh69LoadScheduleStatus } from "@/lib/hh69/admin-data";
import { HH69_SAMPLE_COHORT_ID, hh69AdminSample } from "@/lib/hh69/admin-sample";
import type { Hh69ScheduleStatus } from "@/lib/hh69/project-flow";
import { type Hh69ClassDetail, hh69LoadClass, hh69LoadClubSessions, hh69LoadCredits, hh69LoadWaits } from "@/lib/hh69/sessions";
import { type ClassLearner, lessonNumber, loadClassLearners } from "@/lib/hh69/class-learners";
import { loadCheckinMinutes } from "@/lib/hh69/learner-rules";
import { type WaitQueue, waitNotices, waitQueues, waitResult } from "@/lib/hh69/waits";
import { formatThaiTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import {
  type AdminLessonSlot,
  type CalendarQuery,
  type LessonsAdminTab,
  type MoveTarget,
  closureStatusMessage,
  coachHours,
  generatedStatusMessage,
  isUuid,
  coachLabel,
  lessonsAdminHref,
  lessonsAdminSection,
  lessonsAdminTabs,
  moveTargets,
  parseCalendarQuery,
  parseLessonsTab,
} from "@/lib/lessons/admin";
import { addDays, bangkokDate, getBookingPhase } from "@/lib/lessons/booking";
import { formatMonthLabel, monthRange, weekRange } from "@/lib/lessons/calendar";
import {
  type CoachRequestRow,
  adminCoachQueue,
  adminCoachRequestMessages,
  applySampleNeedsCoach,
  coachRequestFlags,
  coachRequestKindLabels,
  sampleCoachRequests,
} from "@/lib/lessons/coach-requests";
import { type CoachCodeBook, coachCodeProblem, sampleCoachCodeBook } from "@/lib/lessons/coach-code";
import { loadCoachCodeBook, loadCoachCodes } from "@/lib/lessons/coach-code-load";
import { rpcErrorMessage } from "@/lib/lessons/errors";
import { type ProjectSession, type ProjectSessionRow, SAMPLE_PROJECT_SESSION_ID, sampleProjectSessions, toProjectSession } from "@/lib/lessons/project-sessions";
import { type CoachOpenSettings, defaultCoachOpenSettings } from "@/lib/lessons/coach-open";
import { loadCoachOpenSettings } from "@/lib/lessons/coach-open-load";
import { defaultLessonRules } from "@/lib/lessons/rules";
import { lessonSampleData } from "@/lib/lessons/sample-data";
import type { LessonClosure, LessonRosterRow } from "@/lib/lessons/types";
import { collectLoadErrors, dbFailureMessages, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/** The list view starts this many days back (recent rounds still need attendance). */
const LIST_PAST_DAYS = 30;
const LIST_LIMIT = 300;
/** Rounds offered in "ย้ายไปรอบอื่น". */
const MOVE_WINDOW_DAYS = 60;

type AdminLessonsPageProps = {
  searchParams: Promise<Record<string, string | undefined>>;
};

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  ...adminCoachRequestMessages,
  "module-closed": "ปิดให้สมาชิกจองคอร์สแล้ว คาบของโครงการรับสมัครไม่เปลี่ยน",
  "module-opened": "เปิดให้สมาชิกจองคอร์สแล้ว",
  "module-update-failed": "บันทึกไม่สำเร็จ เฉพาะผู้ดูแลชมรมที่เปิดหรือปิดได้",
  "announcement-saved": "บันทึกประกาศแล้ว",
  "attendance-missing": "กรุณาเลือกสถานะเข้าเรียน",
  "attendance-update-failed": "บันทึกการเช็กชื่อไม่สำเร็จ",
  "attendance-updated": "บันทึกการเช็กชื่อแล้ว",
  "booking-already-open": "ตอนนี้เปิดให้สมาชิกจองอยู่แล้ว",
  "booking-moved": "ย้ายผู้เรียนไปรอบใหม่แล้ว สมาชิกได้รับแจ้งเตือนในแอป",
  "booking-opened": "เปิดให้สมาชิกจองรอบเรียนแล้ว ตั้งแต่ตอนนี้",
  "booking-removed": "นำออกแล้ว คนในคิวสำรองลำดับถัดไปได้ที่นั่งแทน",
  "coach-archived": "เก็บผู้สอนถาวรแล้ว",
  "coach-is-member": "ผู้สอนคนนี้เป็นสมาชิก เปลี่ยนที่ รายชื่อสมาชิก > แก้ไข > ประเภทสมาชิก",
  "coach-format-failed": "บันทึกรูปแบบรหัสผู้สอนไม่สำเร็จ",
  "coach-missing": "กรุณากรอกชื่อผู้สอน",
  "coach-not-found": "ไม่พบผู้สอนคนนี้",
  "coach-prefix-invalid": "คำนำหน้ารหัสต้องเป็นตัวอักษรอังกฤษหรือตัวเลข 2–10 ตัว",
  "coach-prefix-saved": "บันทึกคำนำหน้าแล้ว รหัสผู้สอนทุกคนเปลี่ยนตามแล้ว",
  "coach-save-failed": "บันทึกผู้สอนไม่สำเร็จ",
  "coach-saved": "บันทึกผู้สอนแล้ว",
  "coach-type-created": "เพิ่มประเภทผู้สอนแล้ว",
  "coach-type-deleted": "ลบประเภทผู้สอนแล้ว",
  "coach-type-in-use": "ลบประเภทนี้ไม่ได้ เพราะมีผู้สอนใช้อยู่ (นับผู้สอนที่เก็บถาวรด้วย)",
  "coach-type-letters-invalid": "ตัวอักษรของประเภทต้องเป็นตัวอักษรอังกฤษ 1–5 ตัว หรือสองชุดคั่นด้วย / เช่น TP/GI",
  "coach-type-name-invalid": "ชื่อประเภทต้องมี 1–80 ตัวอักษร",
  "coach-type-not-found": "ไม่พบประเภทผู้สอนนี้ อาจถูกลบไปแล้ว",
  "coach-type-saved": "บันทึกประเภทผู้สอนแล้ว",
  "coach-type-taken": "ตัวอักษรนี้มีประเภทอื่นใช้แล้ว ใช้ตัวอักษรอื่น",
  "credits-adjust-failed": "ปรับเครดิตไม่สำเร็จ",
  "day-close-failed": "งดเรียนไม่สำเร็จ",
  "generate-nothing-new": "รอบในช่วงนี้มีอยู่แล้วทั้งหมด ไม่ได้สร้างรอบใหม่",
  "move-failed": "ย้ายรอบไม่สำเร็จ",
  "move-target-missing": "เลือกรอบที่จะย้ายไปก่อน",
  "package-archived": "เก็บแพ็กเกจถาวรแล้ว คนที่ซื้อไปแล้วยังใช้เครดิตได้",
  "package-created": "เพิ่มแพ็กเกจแล้ว",
  "package-credits-invalid": "จำนวนครั้งต้องเป็นจำนวนเต็ม 1–1,000",
  "package-days-invalid": "อายุการใช้ต้องเป็นจำนวนเต็ม 1–3,650 วัน",
  "package-limit-invalid": "จำนวนที่ซื้อได้ต่อคนต้องเป็นจำนวนเต็มตั้งแต่ 1 (หรือเว้นว่าง)",
  "package-missing": "กรุณากรอกชื่อแพ็กเกจ",
  "package-not-found": "ไม่พบแพ็กเกจนี้",
  "package-price-invalid": "ราคาไม่ถูกต้อง",
  "package-restored": "กู้คืนแพ็กเกจแล้ว สถานะ \"ปิดขาย\" เปลี่ยนเป็น \"เปิดขาย\" เมื่อพร้อม",
  "package-save-failed": "บันทึกแพ็กเกจไม่สำเร็จ",
  "package-saved": "บันทึกแพ็กเกจแล้ว",
  "program-archive-failed": "ลบคอร์สไม่สำเร็จ",
  "program-archived": "ลบคอร์สแล้ว (เก็บถาวร) รอบที่ยังไม่มีคนจองของคอร์สนี้ถูกลบไปด้วย กู้คืนได้ที่ \"คอร์สที่เก็บถาวร\"",
  "program-create-failed": "เพิ่มคอร์สเรียนไม่สำเร็จ",
  "program-created": "เพิ่มคอร์สเรียนแล้ว",
  "program-missing": "กรุณากรอกชื่อคอร์สเรียน",
  "program-not-found": "ไม่พบคอร์สเรียน",
  "program-restore-failed": "กู้คืนคอร์สไม่สำเร็จ",
  "program-restored": "กู้คืนคอร์สแล้ว สถานะเป็น \"ปิดใช้งาน\" เปลี่ยนเป็น \"ใช้งาน\" เมื่อพร้อมเปิดรับ",
  "program-update-failed": "บันทึกคอร์สเรียนไม่สำเร็จ",
  "program-updated": "บันทึกคอร์สเรียนแล้ว",
  // From "วันนี้ใครเรียน" (hh69MarkDay).
  ...Object.fromEntries(Object.entries(hh69SessionResults).map(([key, text]) => [`day-${key}`, text])),
  "day-failed": "บันทึกการเช็กชื่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "project-class-created": "สร้างคาบของโครงการและลงชื่อผู้เรียนแล้ว สมาชิกเห็นในหน้า \"คาบเรียนของฉัน\"",
  "rules-saved": "บันทึกกติกาแล้ว",
  "coach-open-saved": "บันทึกการตั้งค่าผู้สอนเปิดรอบสอนเองแล้ว",
  "coach-open-invalid": "ตัวเลขไม่ถูกต้อง: ล่วงหน้า 1–180 วัน และที่นั่ง 1–50 ที่",
  "settings-save-failed": "บันทึกไม่สำเร็จ",
  "settings-saved": "บันทึกช่วงเปิดจองแล้ว",
  "settings-window-invalid": "เวลาปิดจองต้องอยู่หลังเวลาเปิดจอง",
  "slot-already-cancelled": "รอบนี้ยกเลิกไปแล้ว",
  "slot-archive-failed": "ลบรอบเรียนไม่สำเร็จ",
  "slot-archive-has-bookings": "ลบรอบนี้ไม่ได้เพราะยังมีคนจองอยู่ ย้ายหรือนำผู้จองออกก่อน",
  "slot-archived": "ลบรอบเรียนออกจากตารางแล้ว",
  "slot-cancelled": "ยกเลิกรอบแล้ว ผู้จองได้คืนเครดิตและได้รับแจ้งเตือนในแอป",
  "slot-capacity-too-low": "ที่นั่งรวมคิวสำรองน้อยกว่าจำนวนคนที่จองอยู่",
  "slot-create-failed": "สร้างรอบเรียนไม่สำเร็จ",
  "slot-created": "สร้างรอบเรียนแล้ว",
  "slot-created-opened": "สร้างรอบเรียนแล้ว และเปิดให้สมาชิกจองได้เลย",
  "slot-missing": "กรุณากรอกข้อมูลรอบเรียนให้ครบ",
  "slot-not-found": "ไม่พบรอบเรียนนี้",
  "slot-time-invalid": "เวลาเลิกต้องหลังเวลาเริ่ม",
  "slot-update-failed": "บันทึกรอบเรียนไม่สำเร็จ",
  "slot-updated": "บันทึกรอบเรียนแล้ว",
  "text-corrupted": "ข้อความภาษาไทยเสียหาย (แสดงเป็น ???) กรุณาพิมพ์ใหม่ก่อนบันทึก",
  "venue-archived": "เก็บสถานที่ถาวรแล้ว",
  "venue-created": "เพิ่มสถานที่แล้ว",
  "venue-missing": "กรุณากรอกชื่อสถานที่",
  "venue-not-found": "ไม่พบสถานที่นี้",
  "venue-numbers-invalid": "จำนวนช่อง (1–500) และคนต่อช่อง (1–100) ต้องเป็นจำนวนเต็ม",
  "venue-save-failed": "บันทึกสถานที่ไม่สำเร็จ",
  "venue-saved": "บันทึกสถานที่แล้ว",
};

const conflictWords: Record<string, string> = { coach: "ผู้สอน", venue: "สถานที่" };

function statusText(status: string, notBookableYet: string) {
  // จัดให้เรียน / นำออกจากคิว in the class panel (answerWait).
  if (status.startsWith("wait-")) return waitResult(status.slice(5)).text;
  if (status === "slot-created") return `${statusMessages[status]}${notBookableYet}`;
  if (statusMessages[status]) return statusMessages[status];
  const [key, ...rest] = status.split(":");
  const value = rest.join(":");
  switch (key) {
    case "generated":
      return generatedStatusMessage(status, notBookableYet);
    case "day-closed":
      return closureStatusMessage(status);
    case "generate-invalid":
    case "rules-invalid":
    case "credits-invalid":
      return value || null;
    case "rpc":
      return rpcErrorMessage(value);
    case "coach-saved-code":
      return `บันทึกข้อมูลผู้สอนแล้ว แต่รหัสยังไม่เปลี่ยน: ${coachCodeProblem(value)}`;
    case "credits-adjusted": {
      const [delta, remaining] = rest.map(Number);
      return `${delta > 0 ? `เติมเครดิต ${delta}` : `หักเครดิต ${Math.abs(delta)}`} ครั้งแล้ว แพ็กเกจนั้นเหลือ ${remaining} ครั้ง สมาชิกได้รับแจ้งเตือนในแอป`;
    }
    case "program-archive-blocked":
      return `ยังลบคอร์สนี้ไม่ได้ เพราะมี ${value} รอบที่กำลังจะมาถึงและยังมีคนจองอยู่ ย้ายหรือนำผู้จองออกจากรอบเหล่านั้นก่อน`;
    case "slot-capacity-below-seats":
      return `ลดที่นั่งให้น้อยกว่า ${value} คนไม่ได้ เพราะมีคนได้ที่นั่งแล้ว ${value} คน ย้ายหรือนำผู้เรียนออกก่อน`;
    case "slot-waitlist-below-queue":
      return `ลดคิวสำรองให้น้อยกว่า ${value} คนไม่ได้ เพราะมีคนรออยู่ในคิว ${value} คน`;
    case "slot-saved-conflict":
      return `บันทึกแล้ว แต่เวลาชนกับรอบอื่นของ${value.split("+").map((kind) => conflictWords[kind] ?? kind).join("และ")}เดียวกัน ตรวจในปฏิทินอีกครั้ง`;
    default:
      return null;
  }
}

function bannerTone(status: string): BannerTone {
  if (status.startsWith("wait-")) return waitResult(status.slice(5)).done ? "success" : "error";
  const key = status.split(":")[0];
  // "program-missing", "slot-missing"…: a required field was empty.
  if (key.endsWith("-missing")) return "error";
  if (["day-closed", "module-closed", "module-opened", "credits-adjusted", "qr-rotated", "generated", "coach-request-rejected", "project-class-created", "day-marked", "day-unchanged", "day-makeup-granted", "day-makeup-withdrawn", "day-coach-assigned", "day-booked", "day-cancelled", "day-session-cancelled"].includes(key)) return "success";
  if (["slot-saved-conflict", "slot-already-cancelled", "generate-nothing-new", "coach-request-needs-coach"].includes(key)) return "warning";
  if (["coach-saved-code", "coach-type-in-use", "day-failed", "day-forbidden", "day-invalid", "day-not-active", "day-not-found", "day-too-early", "day-makeup-used", "day-not-absent", "day-extra-no-credit", "day-coach-busy", "day-coach-away", "day-coach-not-found", "day-full", "day-no-credit", "day-overlap", "day-already-in", "day-other-cohort", "day-not-booked", "day-pick-learner", "day-coach-same", "day-started", "rpc", "coach-is-member", "move-target-missing", "slot-capacity-below-seats", "slot-waitlist-below-queue", "slot-coach-missing"].includes(key)) return "error";
  return toneForStatus(status);
}

type PanelData = { moveTargets: MoveTarget[]; roster: LessonRosterRow[]; rosterFailed: boolean; slot: AdminLessonSlot };

/** Preview data (bypass mode) of the project class in the sample calendar. */
function sampleClassPanel(today: string): { item: Hh69ClassDetail; members: Map<string, Hh69ApplicantMember> } {
  const seat = (id: string, first_name: string, last_name: string, nickname: string) => ({
    booking: { first_name, last_name, nickname, phone: "0812345678" },
    booking_id: id,
    checked_in_at: null,
    id,
    makeup_granted_at: null,
    source: "schedule" as const,
    status: "booked" as const,
  });
  return {
    item: {
      cancel_reason: null, capacity: 2, coach: "โปรจั๊ม", coach_id: null, coach_name: "โปรจั๊ม", cohort_id: HH69_SAMPLE_COHORT_ID, ends_at: `${today}T20:00:00+07:00`,
      id: SAMPLE_PROJECT_SESSION_ID, is_extra: false, kind: "regular", location: null, min_to_run: 2, place: "สนามไดรฟ์กอล์ฟตัวอย่าง", round_id: null,
      seats: [seat("s1", "สมาชิก", "ตัวอย่าง", "หนึ่ง"), seat("s2", "ผู้เรียน", "ตัวอย่าง", "สอง")], session_index: 1, starts_at: `${today}T19:00:00+07:00`, status: "scheduled", title: "กอล์ฟคนละครึ่ง รุ่น 1",
    },
    members: new Map([["s1", { booking_id: "s1", linked: true, member_code: "PEAGC-0100", member_id: "sample", member_status: "active" }]]),
  };
}

/** One timestamp per request (server component), so the request queue uses the same "now". */
function requestTime() {
  return Date.now();
}

function filterSlots(slots: AdminLessonSlot[], query: CalendarQuery) {
  return slots.filter(
    (slot) =>
      (!query.course || slot.program_id === query.course) &&
      (!query.coach || slot.coach_id === query.coach) &&
      (!query.venue || slot.venue_id === query.venue),
  );
}

export default async function AdminLessonsPage({ searchParams }: AdminLessonsPageProps) {
  const params = await searchParams;
  const tab = parseLessonsTab(params.tab);
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: "/admin/lessons",
    requiredRole: "admin",
    searchParams: params,
  });
  await requireAdminArea("lessons", access);

  const bypass = access.isBypass;
  const today = bangkokDate();
  const query = parseCalendarQuery(params, today);
  const memberQuery = (params.member ?? "").trim().slice(0, 60);
  const range = query.view === "month" ? monthRange(query.date) : weekRange(query.date);

  let base: LessonsBase = { coaches: [], issues: [], programs: [], rules: defaultLessonRules, v2: true, venues: [] };
  const issues: LoadIssue[] = [];
  let calendarSlots: AdminLessonSlot[] = [];
  let listFrom = addDays(today, -LIST_PAST_DAYS);
  let closures: LessonClosure[] = [];
  let panel: PanelData | null = null;
  let memberBooking = { canManage: false, enabled: defaultModuleState.lessons };
  let extras: CourseExtras = {
    activeEnrollments: 0,
    archivedPackages: [],
    archivedPrograms: [],
    issues: [],
    memberResults: [],
    packageStats: new Map(),
    packages: [],
    pendingEnrollments: [],
  };
  let hours = new Map<string, { hours: number; rounds: number }>();
  let coachCodeBook: CoachCodeBook | null = null;
  let acks: number | null = null;
  let coachOpen: CoachOpenSettings = defaultCoachOpenSettings;
  let coachRequests: CoachRequestRow[] = [];
  let projectSessions: ProjectSession[] = [];
  let scheduleStatus: Hh69ScheduleStatus[] = [];
  let waiting: WaitQueue[] = [];
  // "สร้างรอบเรียน" is for a club course, or for a sign-up project (?for=project): then with its learners.
  let projects: { id: string; title: string }[] = [];
  let classProject: Hh69ClassProject | null = null;
  // "วันนี้ใครเรียน": the project classes of a day, the member behind each learner, and the club's own rounds.
  const boardDay = dayParam(params.date, today);
  let dayClasses: DayClass[] = [];
  let dayMembers: Map<string, Hh69ApplicantMember> | undefined;
  let dayFailed = false;
  let daySlots: AdminLessonSlot[] = [];
  // ?class=<id> on the calendar: the panel of one project class.
  const classId = tab === "calendar" && !query.slot && isUuid(params.class) ? params.class : "";
  let classPanel: {
    away?: { reason: string | null } | null;
    awayCoachIds?: Set<string>;
    checkinMinutes?: number;
    coachCode?: string;
    item: Hh69ClassDetail;
    learners?: Map<string, ClassLearner>;
    members: Map<string, Hh69ApplicantMember> | null;
    notes?: Map<string, ClassNote>;
    qr?: string | null;
    takers?: { id: string; label: string }[];
  } | null = null;
  const forProject = tab === "create" && params.for === "project";

  if (bypass) {
    dayClasses = sampleDay(boardDay, "staff");
    const known = dayClasses[0].seats[0].booking_id ?? "";
    dayMembers = new Map([[known, { booking_id: known, linked: true, member_code: "PEAGC-0100", member_id: "sample", member_status: "active" }]]);
    projects = [{ id: HH69_SAMPLE_COHORT_ID, title: "โครงการกอล์ฟตัวอย่าง" }];
    if (forProject) {
      const sample = hh69AdminSample(HH69_SAMPLE_COHORT_ID);
      classProject = hh69ClassProject(HH69_SAMPLE_COHORT_ID, sample.rounds, sample.bookings, (id) => (id === sample.bookings[0]?.id ? 1 : 0));
    }
    const sample = lessonSampleData(today);
    const programName = new Map(sample.programs.map((program) => [program.id, program.name]));
    coachRequests = sampleCoachRequests(today);
    const slots: AdminLessonSlot[] = applySampleNeedsCoach(
      sample.slots.map((slot) => ({
        ...slot,
        program_id: slot.program_id ?? "",
        program_name: programName.get(slot.program_id ?? "") ?? null,
        title: slot.title ?? "รอบเรียน",
      })),
      coachRequests,
    );
    base = { coaches: sample.coaches, issues: [], programs: sample.programs, rules: sample.rules, v2: true, venues: sample.venues };
    calendarSlots = query.view === "list" ? slots : slots.filter((slot) => slot.lesson_date >= range.from && slot.lesson_date <= range.to);
    closures = sample.closures;
    const selected = query.slot ? slots.find((slot) => slot.id === query.slot) : null;
    if (selected) {
      panel = { moveTargets: moveTargets(slots, selected, today), roster: sample.roster, rosterFailed: false, slot: selected };
    }
    const stats = new Map<string, { active: number; pending: number }>();
    sample.enrollments.forEach((row) => {
      if (!row.package_id) return;
      const entry = stats.get(row.package_id) ?? { active: 0, pending: 0 };
      if (row.status === "active") entry.active += 1;
      if (row.status === "pending_payment") entry.pending += 1;
      stats.set(row.package_id, entry);
    });
    extras = {
      activeEnrollments: sample.enrollments.filter((row) => row.status === "active").length,
      archivedPackages: [],
      archivedPrograms: [],
      issues: [],
      memberResults: memberQuery
        ? [{ employee_code: "500123", enrollments: sample.enrollments, full_name: "สมชาย ใจงาม", id: sample.enrollments[0].member_id, member_code: "PEAGC-0012", nickname: "ชาย", phone: "0890000001" }]
        : [],
      packageStats: stats,
      packages: sample.packages,
      pendingEnrollments: sample.enrollments.filter((row) => row.status === "pending_payment").map((row) => ({ ...row, member_name: "สมชาย ใจงาม (ชาย)" })),
    };
    hours = coachHours(slots);
    coachCodeBook = sampleCoachCodeBook(sample.coaches.map((coach) => coach.id));
    projectSessions = sampleProjectSessions(today);
    if (classId === SAMPLE_PROJECT_SESSION_ID) classPanel = sampleClassPanel(today);
    scheduleStatus = [{ cohort_id: HH69_SAMPLE_COHORT_ID, learners: 30, title: "โครงการกอล์ฟตัวอย่าง", unseated: 30, without_member: 27 }];
  } else if (access.clubId) {
    const supabase = await createClient();
    const clubId = access.clubId;
    base = await loadLessonsBase(supabase, clubId);
    issues.push(...base.issues);
    if (tab === "settings") coachOpen = await loadCoachOpenSettings(supabase, clubId);

    if (tab === "calendar" || tab === "create") {
      const db = supabase.schema("hh69");
      const loaded = await hh69LoadCohorts(db, clubId);
      if (!hh69SchemaMissing(loaded.error)) issues.push({ error: loaded.error, label: "โครงการรับสมัคร" });
      projects = loaded.data.map((item) => ({ id: item.id, title: item.is_test ? `${item.title} (ทดสอบ)` : item.title }));
      if (forProject && projects.length) {
        // The project asked for, else the running one with most learners, else the newest.
        const running = params.project ? [] : [...(await hh69LoadScheduleStatus(db, clubId)).data].sort((a, b) => b.learners - a.learners);
        const id = [params.project, running[0]?.cohort_id].find((item) => projects.some((entry) => entry.id === item)) ?? projects[0].id;
        const project = await hh69LoadClassProject(db, id);
        classProject = project.data;
        issues.push({ error: project.error, label: "ผู้เรียนของโครงการ" });
      }
    }

    if (tab === "today") {
      const [loaded, slots] = await Promise.all([loadDay(supabase, boardDay, "staff"), loadSlotsBetween(supabase, clubId, boardDay, boardDay, base.v2)]);
      dayClasses = loaded.classes ?? [];
      daySlots = slots.slots.filter((slot) => slot.status !== "cancelled");
      issues.push({ error: slots.error, label: "รอบเรียน" });
      dayFailed = loaded.failed;
      const found = await Promise.all([...new Set(dayClasses.map((item) => item.cohort_id))].map((id) => hh69LoadApplicantMembers(supabase.schema("hh69"), id)));
      // Without an answer for every project, say nothing rather than call members "not a member".
      if (found.every((item) => !item.error)) dayMembers = new Map(found.flatMap((item) => [...item.data]));
    }

    if (tab === "calendar") {
      // Coach leave / swap requests (migration 20261126090000): the queue above the calendar.
      // Everyone waiting for a project class or group: counts on the calendar, the notice above it and the class panel.
      const waitsLoad = hh69LoadWaits(supabase.schema("hh69"), { clubId });
      const requestsLoad = base.v2 ? loadCoachRequests(supabase, clubId, today) : Promise.resolve({ error: null, requests: [] as CoachRequestRow[] });
      let projectRows: ProjectSessionRow[] = [];
      if (query.view === "list") {
        const list = await loadSlotList(supabase, clubId, base.v2, LIST_PAST_DAYS, LIST_LIMIT);
        calendarSlots = list.slots;
        listFrom = list.from;
        issues.push({ error: list.error, label: "รอบเรียน" });
      } else {
        const [loaded, closureResult, projectResult, statusResult] = await Promise.all([
          loadSlotsBetween(supabase, clubId, range.from, range.to, base.v2),
          base.v2 ? loadClosures(supabase, clubId, range.from, range.to) : Promise.resolve({ closures: [], error: null }),
          hh69LoadClubSessions(supabase.schema("hh69"), clubId, `${range.from}T00:00:00+07:00`, `${addDays(range.to, 1)}T00:00:00+07:00`),
          hh69LoadScheduleStatus(supabase.schema("hh69"), clubId),
        ]);
        scheduleStatus = statusResult.data;
        if (!hh69SchemaMissing(statusResult.error)) issues.push({ error: statusResult.error, label: "โครงการที่ยังไม่จัดตาราง" });
        projectRows = projectResult.data;
        // Without the sign-up schema there are no project classes to show.
        if (!hh69SchemaMissing(projectResult.error)) issues.push({ error: projectResult.error, label: "คาบเรียนของโครงการรับสมัคร" });
        calendarSlots = loaded.slots;
        closures = closureResult.closures;
        issues.push({ error: loaded.error, label: "รอบเรียน" }, { error: closureResult.error, label: "วันงดเรียน" });
      }
      const [requestResult, waitRows, learners] = await Promise.all([requestsLoad, waitsLoad, loadClassLearners(supabase.schema("hh69"), projectRows.map((row) => row.id))]);
      waiting = waitQueues(waitRows.data, requestTime());
      if (!hh69SchemaMissing(waitRows.error)) issues.push({ error: waitRows.error, label: "คิวรอของโครงการ" });
      const waitingFor = new Map(waiting.map((queue) => [queue.targetId, queue.people.length]));
      projectSessions = projectRows.map((row) => toProjectSession({ ...row, waiting: waitingFor.get(row.id) }, { numberOf: (seat) => lessonNumber(learners.get(seat)) }));
      coachRequests = requestResult.requests;
      issues.push({ error: requestResult.error, label: "คำขอลา / สลับรอบของผู้สอน" });

      if (classId) {
        const db = supabase.schema("hh69");
        const found = await hh69LoadClass(db, clubId, classId);
        if (found.data) {
          const [matched, minutes, codes, learners, notes, cohortBookings, credits] = await Promise.all([
            hh69LoadApplicantMembers(db, found.data.cohort_id),
            loadCheckinMinutes(db, [found.data.cohort_id]),
            found.data.coach_id ? loadCoachCodes(supabase, clubId) : new Map<string, string>(),
            loadClassLearners(db, [found.data.id]),
            loadClassNotes(db, [found.data.id]),
            hh69LoadBookings(db, found.data.cohort_id),
            hh69LoadCredits(db, found.data.cohort_id),
          ]);
          if (matched.error) logDbError("admin.lessons class members", matched.error);
          // Who can be put in this class: active learners of the project with classes left, not in it already.
          const inClass = new Set(found.data.seats.filter((seat) => seat.status !== "cancelled").map((seat) => seat.booking_id));
          const takers =
            cohortBookings.error || credits.error
              ? undefined
              : cohortBookings.data
                  .filter((booking) => !booking.cancelled_at && !booking.anonymized_at && !inClass.has(booking.id) && (credits.data.get(booking.id)?.remaining ?? 0) > 0)
                  .map((booking) => ({ id: booking.id, label: `${hh69ApplicantName(booking)} · เหลือ ${credits.data.get(booking.id)?.remaining ?? 0} คาบ` }))
                  .sort((a, b) => a.label.localeCompare(b.label, "th"));
          // Instructors away that day (the class's own one gets a warning), and the QR while check-in is open.
          const checkinMinutes = minutes.get(found.data.cohort_id);
          const [away, qr] = await Promise.all([
            loadAwayOn(supabase, base.coaches.map((coach) => coach.id), hh69BangkokDate(found.data.starts_at) ?? today),
            classQrOpen(found.data, requestTime(), checkinMinutes ?? HH69_CHECKIN_MINUTES) ? loadClassQrUrl(db, found.data.id) : Promise.resolve(null),
          ]);
          classPanel = {
            away: found.data.coach_id ? awayOn(away.filter((row) => row.coach_id === found.data?.coach_id), hh69BangkokDate(found.data.starts_at) ?? today) : null,
            awayCoachIds: new Set(away.map((row) => row.coach_id)),
            checkinMinutes,
            coachCode: codes.get(found.data.coach_id ?? ""),
            item: found.data,
            learners,
            members: matched.error ? null : matched.data,
            notes,
            qr,
            takers,
          };
        } else issues.push({ error: found.error, label: "รายชื่อในคาบ" });
      }

      if (query.slot) {
        if (base.v2) {
          // Offers that ran out are handed to the next person before the roster is read.
          const { error } = await supabase.rpc("expire_lesson_offers", { p_club_id: clubId });
          if (error) logDbError("admin.lessons expire_lesson_offers", error);
        }
        const found = calendarSlots.find((slot) => slot.id === query.slot) ?? (await loadSlot(supabase, clubId, query.slot, base.v2)).slot;
        if (found) {
          const [roster, upcoming] = await Promise.all([
            loadRoster(supabase, clubId, found, base.v2),
            base.v2 ? loadSlotsBetween(supabase, clubId, today, addDays(today, MOVE_WINDOW_DAYS), true) : Promise.resolve({ error: null, outdated: false, slots: [] }),
          ]);
          if (roster.error) logDbError("admin.lessons roster", roster.error);
          panel = { moveTargets: moveTargets(upcoming.slots, found, today), roster: roster.roster, rosterFailed: Boolean(roster.error), slot: found };
        }
      }
    }

    if (tab === "courses" || tab === "packages") {
      const [loadedExtras, modules, manager] = await Promise.all([
        loadCourseExtras(supabase, clubId, base.v2, memberQuery),
        getClubModules(supabase, clubId),
        getStaffClub(["platform_owner", "club_admin"]),
      ]);
      extras = loadedExtras;
      memberBooking = { canManage: manager.status === "ok", enabled: modules.lessons };
      issues.push(...extras.issues);
    }

    if (tab === "coaches" && base.v2) {
      const month = monthRange(today);
      const [monthSlots, codeBook] = await Promise.all([
        loadSlotsBetween(supabase, clubId, `${today.slice(0, 7)}-01`, month.lastOfMonth, true),
        loadCoachCodeBook(supabase, clubId),
      ]);
      hours = coachHours(monthSlots.slots);
      coachCodeBook = codeBook.book;
      issues.push({ error: codeBook.error, label: "รหัสผู้สอน" });
      issues.push({ error: monthSlots.error, label: "ชั่วโมงสอน" });
    }

    if (tab === "announcement") {
      const result = await countAnnouncementAcks(supabase, clubId, base.rules.announcement_version);
      acks = result.error ? null : result.count;
      if (result.error) logDbError("admin.lessons announcement acks", result.error);
    }
  }

  const v2 = base.v2;
  let loadError = collectLoadErrors("admin.lessons", issues);
  if (!v2 && !bypass) {
    loadError = { labels: ["ผู้สอน สถานที่ แพ็กเกจ เครดิต เช็กชื่อด้วย QR งดเรียนทั้งวัน", ...(loadError?.labels ?? [])], outdated: true };
  }

  const rules = bypass ? { ...base.rules, booking_open_at: base.rules.booking_open_at ?? "2026-01-01T01:00:00.000Z" } : base.rules;
  const bookingPhase = getBookingPhase(rules);
  const booking = { openAt: rules.booking_open_at, phase: bookingPhase };
  const phase = phaseInfo[bookingPhase];
  const activePrograms = base.programs.filter((program) => program.status === "active");
  const usesCredits = base.programs.some((program) => program.requires_package);
  const shownSlots = filterSlots(calendarSlots, query);

  const section = lessonsAdminSection(tab);
  const sectionTabs = tab === "create" ? [] : lessonsAdminTabs.filter((item) => section.tabs.includes(item.key));
  const notBookableYet = bookingPhase !== "open" ? " · สมาชิกยังจองไม่ได้จนกว่าจะเปิดจอง (ตั้งได้ที่เมนู \"กติกาและประกาศ\")" : "";
  const statusMessage = params.status ? statusText(params.status, notBookableYet) : null;
  const tabHref = (key: LessonsAdminTab, hash?: string) => lessonsAdminHref({ bypass, hash, tab: key });
  const createHref = (extra: Record<string, string>) => lessonsAdminHref({ bypass, extra, tab: "create" });
  const classDefaults = {
    date: /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? "") ? params.date : undefined,
    start: /^\d{2}:\d{2}$/.test(params.time ?? "") ? params.time : undefined,
  };
  const tabCounts: Partial<Record<LessonsAdminTab, number>> = { coaches: v2 ? base.coaches.length : undefined, courses: base.programs.length };
  // Add forms open in side panels (CreateDrawer): a new render closes the one just submitted
  // unless the page now shows an error.
  const drawer = { failed: Boolean(params.status) && bannerTone(params.status ?? "") === "error", version: requestTime() };
  const courseProps = { ...drawer, bypass, coaches: base.coaches, extras, memberQuery, programs: base.programs, v2, venues: base.venues };
  const panelReturnTo = lessonsAdminHref({ ...query, bypass });
  const calendarReturnTo = lessonsAdminHref({ ...query, bypass, slot: "" });
  const AddIcon = appIcons.add;
  const updatedLabel = formatThaiTime(new Date(requestTime()).toISOString());
  const coachQueue = adminCoachQueue(coachRequests, requestTime());
  const coachFlags = coachRequestFlags(coachQueue);
  const classFlag = classId ? coachFlags[classId] : undefined;
  const classRequest = classFlag ? coachRequests.find((row) => row.id === classFlag.requestId) : undefined;
  const panelFlag = panel ? coachFlags[panel.slot.id] : undefined;
  const panelRequest = panelFlag ? coachRequests.find((row) => row.id === panelFlag.requestId) : undefined;

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <LessonsOpenHash key={params.status ?? ""} />
      <div className="mx-auto w-full max-w-7xl">
        <PageHeader
          actions={
            // The header button belongs to the calendar; the other tabs have "+ เพิ่ม…" on each list.
            tab === "calendar" ? (
              <Link className={buttonPrimary} href={tabHref("create")}>
                <AddIcon className="size-4" aria-hidden="true" />
                สร้างรอบเรียน
              </Link>
            ) : tab === "create" ? (
              <Link className={buttonSecondary} href={tabHref("calendar")}>
                กลับไปปฏิทิน
              </Link>
            ) : null
          }
          description={tab === "today" ? "ทุกคาบของวัน พร้อมชื่อผู้เรียน และเช็กชื่อได้ในหน้าเดียว" : forProject ? "เลือกผู้เรียนทั้งกลุ่มหรือบางคน แล้วกำหนดวันและเวลา" : tab === "create" ? "สร้างรอบซ้ำทุกสัปดาห์ในครั้งเดียว เห็นทุกรอบก่อนบันทึก" : section.description}
          title={tab === "create" ? "สร้างรอบเรียน" : section.title}
        />

        {statusMessage && params.status ? (
          <StatusBanner className="mt-5" floating tone={bannerTone(params.status)}>
            {statusMessage}
          </StatusBanner>
        ) : null}

        <LoadErrorBanner error={loadError} />

        {bypass ? (
          <StatusBanner className="mt-5" tone="warning">
            โหมดทดลอง: แสดงข้อมูลตัวอย่าง บันทึกจริงไม่ได้
          </StatusBanner>
        ) : null}

        {sectionTabs.length > 1 ? <nav aria-label={`ส่วนของหน้า${section.title}`} className="-mx-4 mt-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex min-w-max gap-1 border-b border-line">
            {sectionTabs.map((item) => {
              const active = item.key === tab;
              const count = tabCounts[item.key];
              return (
                <li key={item.key}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={`-mb-px inline-flex h-11 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition ${active ? "border-brand-600 text-brand-600" : "border-transparent text-ink-muted hover:border-line hover:text-brand-600"}`}
                    href={tabHref(item.key)}
                  >
                    {item.label}
                    {count !== undefined ? (
                      <span className={`rounded-full px-2 text-xs font-medium tabular-nums ${active ? "bg-brand-50 text-brand-600" : "bg-neutral-bg text-ink-muted"}`}>{count}</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav> : null}

        {tab === "today" ? (
          <div className="mt-6 grid gap-5">
            <DayNav day={boardDay} href={(date) => lessonsAdminHref({ bypass, date, tab: "today" })} today={today} />
            {bypass ? null : <Hh69AdminAutoRefresh seconds={15} updatedLabel={updatedLabel} />}
            {dayFailed ? <StatusBanner tone="error">โหลดคาบเรียนของโครงการไม่สำเร็จ ลองโหลดหน้าใหม่</StatusBanner> : <DayBoard classes={dayClasses} day={boardDay} disabled={bypass} members={dayMembers} nowMs={requestTime()} viewer="staff" />}
            {daySlots.length ? (
              <section aria-labelledby="day-club-rounds">
                <h2 className="text-h3 font-semibold text-ink" id="day-club-rounds">
                  รอบของคอร์สชมรม
                </h2>
                <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-white">
                  {daySlots.map((slot) => (
                    <li key={slot.id}>
                      <Link className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 px-4 py-2.5 text-sm hover:bg-canvas" href={lessonsAdminHref({ bypass, date: slot.lesson_date, slot: slot.id })}>
                        <span className="min-w-0">
                          <span className="font-semibold tabular-nums text-ink">
                            {slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}
                          </span>{" "}
                          <span className="text-ink">{slot.title}</span>
                        </span>
                        <span className="text-ink-muted">
                          {slot.seats_taken ?? slot.booked_count}/{slot.capacity} คน · <span className="font-semibold text-brand-600">ดูรายชื่อและเช็กชื่อ</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === "calendar" ? (
          <div className="mt-6 grid gap-4">
            <Hh69ScheduleNotice rows={scheduleStatus} />
            <Hh69WaitNotice rows={waitNotices(waiting)} />
            {/* Not while a club round is open: its form may hold changes that are not saved yet. */}
            {bypass || panel ? null : <Hh69AdminAutoRefresh seconds={15} updatedLabel={updatedLabel} />}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-white px-4 py-3 shadow-card">
              <StatusBadge tone={phase.tone}>{phase.label}</StatusBadge>
              <span className="min-w-0 flex-1 text-sm text-ink-muted">{phaseDetail(bookingPhase, rules)}</span>
              <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 underline-offset-4 hover:underline sm:min-h-0" href={tabHref("settings", "booking-window")}>
                ตั้งช่วงเปิดจอง
              </Link>
            </div>

            <LessonsAdminCoachRequests
              bypass={bypass}
              coaches={base.coaches}
              queue={coachQueue}
              returnTo={lessonsAdminHref({ ...query, bypass, hash: "coach-requests", slot: "" })}
              slotHref={(row, date) =>
                lessonsAdminHref({
                  ...query,
                  bypass,
                  date: query.view === "list" && !row.session_id ? query.date : date,
                  // The list view shows no project classes: open the class on the week it is in.
                  ...(row.session_id ? { extra: { class: row.session_id }, slot: "", view: query.view === "list" ? ("week" as const) : query.view } : { slot: row.slot_id }),
                })
              }
            />

            <LessonsAdminQuickAdd
              booking={booking}
              coaches={base.coaches}
              cutoffHours={rules.change_cutoff_hours}
              disabled={bypass}
              programs={activePrograms}
              projectHref={projects.length ? createHref({ for: "project" }) : null}
              returnTo={calendarReturnTo}
              v2={v2}
              venues={base.venues}
              version={drawer.version}
            >
              <LessonsAdminCalendar
                allSlots={calendarSlots}
                bypass={bypass}
                closures={closures}
                coachFlags={coachFlags}
                coaches={base.coaches}
                programs={base.programs}
                projectSessions={projectSessions}
                query={query}
                selectedClass={classId}
                returnTo={calendarReturnTo}
                slots={shownSlots}
                today={today}
                v2={v2}
                venues={base.venues}
              />
            </LessonsAdminQuickAdd>

            {query.view === "list" ? (
              <LessonsAdminSlotList
                from={listFrom}
                limit={LIST_LIMIT}
                props={{ bypass, closures, coachFlags, coaches: base.coaches, programs: base.programs, query, slots: shownSlots, today, v2, venues: base.venues }}
              />
            ) : null}

            {query.view !== "list" && !calendarSlots.length && !projectSessions.length ? (
              <section className={`${card} text-center`}>
                <p className="text-sm text-ink-muted">ช่วงนี้ยังไม่มีรอบเรียน สร้างรอบซ้ำทุกสัปดาห์ได้ในขั้นตอนเดียว</p>
                <Link className={`${buttonPrimary} mt-3`} href={tabHref("create")}>
                  <AddIcon className="size-4" aria-hidden="true" />
                  สร้างรอบเรียน
                </Link>
              </section>
            ) : null}

            {query.view !== "list" ? <LessonsAdminClosureList closures={closures} venues={base.venues} /> : null}

            {classPanel ? (
              <LessonsAdminDrawer closeHref={calendarReturnTo} title={`ผู้เรียนในคาบ ${classPanel.item.title}`}>
                <Hh69ClassPanel
                  away={classPanel.away}
                  awayCoachIds={classPanel.awayCoachIds}
                  checkinMinutes={classPanel.checkinMinutes}
                  closeHref={calendarReturnTo}
                  coachCode={classPanel.coachCode}
                  coaches={base.coaches.filter((coach) => coach.status === "active" && !coach.archived_at).map((coach) => ({ id: coach.id, label: coachLabel(coach) }))}
                  disabled={bypass}
                  item={classPanel.item}
                  learners={classPanel.learners}
                  members={classPanel.members}
                  notes={classPanel.notes}
                  nowMs={requestTime()}
                  qr={classPanel.qr}
                  queue={waiting.find((queue) => queue.targetId === classId)}
                  request={
                    classFlag && classRequest ? (
                      <CoachRequestPanelNotice bypass={bypass} coaches={base.coaches} returnTo={lessonsAdminHref({ ...query, bypass, extra: { class: classPanel.item.id } })} row={classRequest} state={classFlag.state} />
                    ) : undefined
                  }
                  returnTo={lessonsAdminHref({ ...query, bypass, extra: { class: classPanel.item.id } })}
                  takers={classPanel.takers}
                />
              </LessonsAdminDrawer>
            ) : null}

            {panel ? (
              <LessonsAdminDrawer closeHref={calendarReturnTo} title={`รอบ ${panel.slot.title}`}>
                <LessonsAdminSlotPanel
                  bypass={bypass}
                  closeHref={calendarReturnTo}
                  coachRequest={
                    panelFlag && panelRequest && panel.slot.status !== "cancelled"
                      ? {
                          badge: (
                            <StatusBadge tone={panelFlag.state === "needs_coach" ? "danger" : "warning"}>
                              {panelFlag.state === "needs_coach" ? "ต้องหาผู้สอนแทน" : `ผู้สอน${coachRequestKindLabels[panelFlag.kind]} · รออนุมัติ`}
                            </StatusBadge>
                          ),
                          notice: <CoachRequestPanelNotice bypass={bypass} coaches={base.coaches} returnTo={panelReturnTo} row={panelRequest} state={panelFlag.state} />,
                        }
                      : null
                  }
                  coaches={base.coaches}
                  cutoffHours={rules.change_cutoff_hours}
                  moveTargets={panel.moveTargets}
                  programs={base.programs}
                  qrHref={v2 ? `/admin/lessons/slots/${panel.slot.id}/qr${bypass ? "?bypass=admin" : ""}` : null}
                  returnTo={panelReturnTo}
                  roster={panel.roster}
                  rosterFailed={panel.rosterFailed}
                  slot={panel.slot}
                  v2={v2}
                  venues={base.venues}
                />
              </LessonsAdminDrawer>
            ) : null}
          </div>
        ) : null}

        {tab === "create" && projects.length ? (
          <nav aria-label="สร้างรอบเรียนให้ใคร" className="mt-6 grid gap-2 sm:grid-cols-2">
            {[
              { active: !forProject, hint: "เปิดให้สมาชิกจองเอง สร้างซ้ำทุกสัปดาห์ได้", href: createHref({}), label: "คอร์สของชมรม" },
              { active: forProject, hint: "คาบสำรองหรือคาบพิเศษ พร้อมลงชื่อผู้เรียนให้เลย", href: createHref({ for: "project" }), label: "ผู้เรียนของโครงการรับสมัคร" },
            ].map((item) => (
              <Link
                aria-current={item.active ? "page" : undefined}
                className={`rounded-xl border px-4 py-3 transition ${item.active ? "border-brand-600 bg-brand-50" : "border-line bg-white hover:border-brand-600"}`}
                href={item.href}
                key={item.label}
              >
                <span className={`block font-semibold ${item.active ? "text-brand-600" : "text-ink"}`}>{item.label}</span>
                <span className="block text-sm text-ink-muted">{item.hint}</span>
              </Link>
            ))}
          </nav>
        ) : null}

        {forProject && classProject ? (
          <div className="mt-4">
            <Hh69ProjectClassForm
              coaches={base.coaches.filter((coach) => coach.status === "active").map((coach) => ({ full_name: coach.full_name, id: coach.id, nickname: coach.nickname }))}
              defaults={classDefaults}
              disabled={bypass}
              key={classProject.id}
              project={classProject}
              projectHrefs={Object.fromEntries(projects.map((item) => [item.id, createHref({ date: classDefaults.date ?? "", for: "project", project: item.id, time: classDefaults.start ?? "" })]))}
              projects={projects}
              today={today}
            />
          </div>
        ) : null}

        {tab === "create" && !(forProject && classProject) ? (
          activePrograms.length ? (
            <div className="mt-6">
              <LessonsAdminGenerator
                booking={booking}
                bypass={bypass}
                coaches={base.coaches}
                cutoffHours={rules.change_cutoff_hours}
                programs={activePrograms}
                today={today}
                v2={v2}
                venues={base.venues}
              />
            </div>
          ) : (
            <section className={`mt-6 ${card} text-center`}>
              <p className="text-sm text-ink-muted">ต้องมีคอร์สที่สถานะ &quot;ใช้งาน&quot; อย่างน้อย 1 คอร์สก่อน จึงจะสร้างรอบเรียนได้</p>
              <Link className={`${buttonPrimary} mt-3`} href={tabHref("courses")}>
                <GraduationCap className="size-4" aria-hidden="true" />
                เพิ่มคอร์ส
              </Link>
            </section>
          )
        ) : null}

        {tab === "courses" || tab === "packages" ? <LessonsMemberBookingSwitch {...memberBooking} tab={tab} /> : null}

        {tab === "courses" ? <LessonsAdminCourses {...courseProps} /> : null}

        {tab === "packages" ? <LessonsAdminPackages {...courseProps} /> : null}

        {tab === "coaches" ? (
          <LessonsAdminCoaches
            {...drawer}
            bypass={bypass}
            codeBook={coachCodeBook}
            coaches={base.coaches}
            hours={hours}
            monthLabel={`เดือน${formatMonthLabel(today)}`}
            v2={v2}
            venues={base.venues}
          />
        ) : null}

        {tab === "settings" ? <LessonsAdminRules bypass={bypass} coachOpen={coachOpen} phase={bookingPhase} rules={rules} usesCredits={usesCredits} v2={v2} /> : null}

        {tab === "announcement" ? <LessonsAdminAnnouncement acks={bypass ? 18 : acks} bypass={bypass} rules={rules} /> : null}
      </div>
    </main>
  );
}
