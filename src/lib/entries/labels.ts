// Words and choices of the competition entry form, shared by the public pages, the staff pages and
// the member pages. No server code here, so client components may import it.

import type { StatusTone } from "@/lib/status";

/** events.entry_mode: who may enter this event, and how. */
export type EntryMode = "member" | "form_members" | "form_public";

export const entryModes: EntryMode[] = ["member", "form_members", "form_public"];

export const entryModeLabels: Record<EntryMode, string> = {
  form_members: "สมาชิก กรอกใบสมัคร",
  form_public: "ทุกคนที่มีลิงก์ ไม่ต้องมีบัญชี",
  member: "สมาชิก กดสมัครในแอป",
};

export const entryModeHints: Record<EntryMode, string> = {
  form_members: "เข้าสู่ระบบก่อน แล้วกรอกใบสมัคร เช่น ประเภท แต้มต่อ เลขสมาชิกสมาคม",
  form_public: "ส่งลิงก์ให้ใครก็ได้ คนที่ยังไม่เป็นสมาชิกชมรมก็สมัครได้ แล้วค่อยสมัครสมาชิกภายหลัง",
  member: "กดสมัครครั้งเดียวจากหน้าสมาชิก ไม่ต้องกรอกอะไรเพิ่ม",
};

export function isEntryMode(value: unknown): value is EntryMode {
  return entryModes.includes(value as EntryMode);
}

/** This event takes entries on the form (/apply/<slug>) instead of one press on the member page. */
export function usesEntryForm(mode: string | null | undefined) {
  return mode === "form_members" || mode === "form_public";
}

/** event_entries.review_status: what staff decided about the entry. */
export type ReviewStatus = "waiting" | "approved" | "returned" | "rejected";

export const reviewStatusLabels: Record<ReviewStatus, string> = {
  approved: "ผ่านการตรวจสิทธิ์",
  rejected: "ไม่รับสมัคร",
  returned: "ส่งกลับให้แก้ไข",
  waiting: "รอตรวจสิทธิ์",
};

/** event_entry_checks().association: the entry compared with the association directory. Staff only. */
export type AssociationResult = "ok" | "name_differs" | "code_differs" | "inactive" | "not_found" | "no_directory";

export const associationLabels: Record<AssociationResult, string> = {
  code_differs: "เลขสมาชิกสมาคมไม่ตรง",
  inactive: "สถานะในสมาคมไม่ปกติ",
  name_differs: "รหัสตรง แต่ชื่อไม่ตรง",
  no_directory: "ยังไม่มีข้อมูลสมาคมให้เทียบ",
  not_found: "ไม่พบในข้อมูลสมาคม",
  ok: "เป็นสมาชิกสมาคม",
};

/** What staff do next for each result. */
export const associationHints: Record<AssociationResult, string> = {
  code_differs: "ดูเลขที่กรอกกับข้อมูลสมาคม แล้วแก้ให้ตรงหรือส่งกลับให้ผู้สมัครแก้",
  inactive: "พ้นสมาชิกหรือถูกระงับ ให้ผู้สมัครติดต่อสมาคมก่อน",
  name_differs: "อาจเปลี่ยนชื่อหรือพิมพ์ผิด เทียบกับข้อมูลสมาคมก่อนตัดสิน",
  no_directory: "นำเข้ารายชื่อสมาคมที่เมนู “ข้อมูลสมาชิก สฟภ.” แล้วผลตรวจจะขึ้นเอง",
  not_found: "รหัสพนักงานอาจผิด หรือยังไม่ได้เป็นสมาชิกสมาคม",
  ok: "รหัส ชื่อ และเลขสมาชิกสมาคมตรงกัน",
};

export const associationTones: Record<AssociationResult, StatusTone> = {
  code_differs: "warning",
  inactive: "danger",
  name_differs: "warning",
  no_directory: "neutral",
  not_found: "danger",
  ok: "success",
};

/** event_entry_checks().member_state: does the entrant belong to the club already? */
export type EntrantMemberState = "member" | "applied" | "none";

export const entrantMemberLabels: Record<EntrantMemberState, string> = {
  applied: "สมัครสมาชิกแล้ว รออนุมัติ",
  member: "เป็นสมาชิกชมรม",
  none: "ยังไม่ได้สมัครสมาชิก",
};

export const entrantMemberTones: Record<EntrantMemberState, StatusTone> = {
  applied: "warning",
  member: "success",
  none: "neutral",
};

/** event_selections.result */
export type SelectionResult = "selected" | "reserve" | "not_selected";

export const selectionResults: SelectionResult[] = ["selected", "reserve", "not_selected"];

export const selectionLabels: Record<SelectionResult, string> = {
  not_selected: "ไม่ผ่านการคัดเลือก",
  reserve: "ตัวสำรอง",
  selected: "ตัวจริง",
};

export const selectionTones: Record<SelectionResult, StatusTone> = {
  not_selected: "neutral",
  reserve: "info",
  selected: "success",
};

/** events.selection_slots: how many are picked per division; key "" when the event has no divisions. */
export type SelectionSlots = Record<string, { main: number; reserve: number }>;

export function parseSelectionSlots(value: unknown): SelectionSlots {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([division, slots]) => {
      const raw = (slots && typeof slots === "object" ? slots : {}) as { main?: unknown; reserve?: unknown };
      const count = (input: unknown) => (Number.isInteger(Number(input)) && Number(input) > 0 ? Number(input) : 0);
      return [division, { main: count(raw.main), reserve: count(raw.reserve) }];
    }),
  );
}

/** Personal data of entrants who never became members is erased this many days after the event: public.event_entry_keep_days(). */
export const ENTRY_KEEP_DAYS = 90;

/** Message for every ?status= the entry actions send back, on the public pages and for staff. */
export const entryMessages: Record<string, string> = {
  "already-registered": "รหัสพนักงานนี้สมัครกิจกรรมนี้แล้ว ใช้เลขที่ใบสมัครกับเบอร์โทรเพื่อดูสถานะ",
  "entry-bot": "ยืนยันตัวตนไม่ผ่าน กรุณาลองใหม่",
  "entry-closed": "ปิดรับสมัครแล้ว",
  "entry-failed": "ระบบขัดข้อง ข้อมูลที่กรอกยังอยู่ ลองอีกครั้งในอีกสักครู่",
  "entry-invalid": "ข้อมูลบางช่องยังไม่ถูกต้อง ตรวจช่องที่มีข้อความสีแดง",
  "entry-network": "ส่งไม่สำเร็จ ข้อมูลที่กรอกยังอยู่ ตรวจอินเทอร์เน็ตแล้วกดอีกครั้ง",
  "entry-not-editable": "ใบสมัครนี้แก้ไขไม่ได้แล้ว โหลดหน้านี้ใหม่เพื่อดูสถานะล่าสุด",
  "entry-not-found": "ไม่พบใบสมัคร ตรวจเลขที่ใบสมัครและเบอร์โทรอีกครั้ง ถ้าลองหลายครั้งแล้ว รอ 1 ชั่วโมงหรือติดต่อเจ้าหน้าที่ชมรม",
  "entry-not-open": "ยังไม่ถึงเวลาเปิดรับสมัคร",
  "entry-resubmitted": "ส่งใบสมัครที่แก้ไขแล้ว เจ้าหน้าที่จะตรวจอีกครั้ง",
  "entry-sent": "ส่งใบสมัครแล้ว",
  "entry-sent-no-slip": "ส่งใบสมัครแล้ว แต่บันทึกสลิปไม่สำเร็จ แนบสลิปอีกครั้งที่หัวข้อชำระเงินด้านล่าง",
  "entry-sent-queue": "ที่นั่งเต็มพอดีระหว่างที่ส่ง ใบสมัครและสลิปถึงชมรมแล้ว ตอนนี้คุณอยู่ในคิวสำรอง",
  "entry-signed-out": "หมดเวลาเข้าสู่ระบบ เข้าสู่ระบบใหม่แล้วส่งอีกครั้ง ข้อมูลที่กรอกยังอยู่ แต่ต้องเลือกสลิปใหม่",
  "entry-too-many": "เบอร์โทรนี้ใช้สมัครครบ 5 คนแล้ว ใช้เบอร์อื่นหรือติดต่อผู้จัด",
  "entry-withdraw-paid": "ถอนใบสมัครเองไม่ได้ เพราะส่งสลิปแล้ว ติดต่อเจ้าหน้าที่ชมรมเพื่อยกเลิกและรับเงินคืน",
  "entry-withdrawn": "ถอนใบสมัครแล้ว",
  "member-not-approved": "กิจกรรมนี้เปิดรับเฉพาะสมาชิกที่อนุมัติแล้ว",
  "module-disabled": "ชมรมปิดการรับสมัครกิจกรรมไว้ชั่วคราว",
  "terms-changed": "ประกาศเพิ่งถูกแก้ไข อ่านและกดรับทราบอีกครั้ง",
  "text-corrupted": "ข้อความภาษาไทยเสียหาย (แสดงเป็น ???) พิมพ์ใหม่ก่อนส่ง",
};
