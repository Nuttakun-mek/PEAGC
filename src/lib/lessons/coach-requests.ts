// Coach leave / swap requests ("ขอลา / สลับรอบกับผู้สอนคนอื่น (แอดมินอนุมัติ)", audit p.19), table
// lesson_coach_requests (migration 20261126090000). Pure view logic for the admin queue, the slot
// drawer badge, the calendar warning and the coach portal; tested in coach-requests.test.ts.
import { hh69BangkokClock, hh69BangkokDate } from "../hh69/admin";
import { addDays, lessonStartAt } from "./booking";
import { lessonSampleData, sampleLessonIds } from "./sample-data";
import type { LessonSlotRow } from "./types";
import type { StatusTone } from "../status";

export type CoachRequestKind = "leave" | "swap";
export type CoachRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export type CoachRequestSlot = Pick<LessonSlotRow, "capacity" | "coach_id" | "coach_name" | "end_time" | "id" | "lesson_date" | "seats_taken" | "start_time" | "status" | "venue" | "waitlist_count"> & {
  archived_at?: string | null;
  title: string;
};

/** lesson_coach_requests row with its round (embedded `lesson_slots`). */
export type CoachRequestRow = {
  coach_id: string;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  id: string;
  kind: CoachRequestKind;
  new_coach_id: string | null;
  reason: string | null;
  /** set for a project class (hh69.sessions); `slot` and `slot_id` then describe that class */
  session_id?: string | null;
  slot: CoachRequestSlot | null;
  slot_id: string;
  status: CoachRequestStatus;
  target_coach_id: string | null;
};

export const coachRequestColumns =
  "id, slot_id, session_id, coach_id, kind, target_coach_id, reason, status, new_coach_id, decided_at, decision_note, created_at";
export const coachRequestSlotColumns =
  "id, title, lesson_date, start_time, end_time, status, coach_id, coach_name, venue, capacity, seats_taken, waitlist_count, archived_at";

export const coachRequestKindLabels: Record<CoachRequestKind, string> = {
  leave: "ขอลา",
  swap: "ขอสลับผู้สอน",
};

export const coachRequestStatusLabels: Record<CoachRequestStatus, string> = {
  approved: "อนุมัติแล้ว",
  cancelled: "ยกเลิกคำขอแล้ว",
  pending: "รออนุมัติ",
  rejected: "ไม่อนุมัติ",
};

const statusTones: Record<CoachRequestStatus, StatusTone> = {
  approved: "success",
  cancelled: "neutral",
  pending: "warning",
  rejected: "danger",
};

export function coachRequestTone(status: string | null | undefined): StatusTone {
  return (status && statusTones[status as CoachRequestStatus]) || "neutral";
}

export function coachRequestStatusLabel(status: string | null | undefined) {
  return (status && coachRequestStatusLabels[status as CoachRequestStatus]) || "ไม่ทราบสถานะ";
}

/** hh69.request_classes row: the project class behind a request. */
export type RequestClassRow = {
  capacity: number;
  coach_id: string | null;
  coach_name: string | null;
  ends_at: string;
  location: string | null;
  request_id: string;
  session_id: string;
  starts_at: string;
  status: string;
  taken: number;
  title: string;
};

/** A project class in the shape of a round, so the queue, flags and forms treat both alike. */
export function requestClassSlot(row: RequestClassRow): CoachRequestSlot {
  return {
    capacity: row.capacity,
    coach_id: row.coach_id,
    // Without an instructor the class carries a text for the learners ("รอผู้สอนแทน").
    coach_name: row.coach_id ? row.coach_name : null,
    end_time: hh69BangkokClock(row.ends_at),
    id: row.session_id,
    lesson_date: hh69BangkokDate(row.starts_at),
    seats_taken: row.taken,
    start_time: hh69BangkokClock(row.starts_at),
    status: row.status === "cancelled" ? "cancelled" : "open",
    title: row.title,
    venue: row.location,
    waitlist_count: 0,
  };
}

type Names = ReadonlyMap<string, string>;

const nameOf = (names: Names, id: string | null | undefined, fallback = "ผู้สอนอีกคน") => (id ? (names.get(id) ?? fallback) : fallback);

/** "ขอลา" / "ขอให้ สุภาวดี แสงทอง (โปรแนน) สอนแทน" */
export function describeCoachRequest(row: Pick<CoachRequestRow, "kind" | "target_coach_id">, names: Names) {
  return row.kind === "swap" ? `ขอให้ ${nameOf(names, row.target_coach_id)} สอนแทน` : "ขอลา";
}

/** What happened to the round after the decision (coach portal and admin history). */
export function coachRequestOutcome(row: Pick<CoachRequestRow, "decision_note" | "kind" | "new_coach_id" | "status"> & Partial<Pick<CoachRequestRow, "slot">>, names: Names) {
  if (row.slot?.status === "cancelled" && !row.new_coach_id && row.status !== "cancelled") return "คาบนี้ถูกยกเลิกแล้ว ไม่ต้องสอน";
  if (row.status === "approved") {
    if (row.new_coach_id) return `${nameOf(names, row.new_coach_id)} สอนแทน`;
    return row.kind === "leave" ? "อนุมัติลาแล้ว ชมรมกำลังหาผู้สอนแทน" : "อนุมัติแล้ว";
  }
  if (row.status === "rejected") return row.decision_note ? `ไม่อนุมัติ: ${row.decision_note}` : "ไม่อนุมัติ สอนตามเดิม";
  if (row.status === "cancelled") return "ยกเลิกคำขอแล้ว สอนตามเดิม";
  return "รอผู้ดูแลอนุมัติ";
}

/** Round still ahead and running (requests are only made / decided for these). */
export function isRequestableSlot(slot: Pick<CoachRequestSlot, "lesson_date" | "start_time" | "status"> & { archived_at?: string | null }, now: number = Date.now()) {
  return slot.status !== "cancelled" && !slot.archived_at && lessonStartAt(slot.lesson_date, slot.start_time).getTime() > now;
}

/** Leave approved without a replacement and nobody picked yet: the round has no coach. */
export function needsCoach(row: CoachRequestRow) {
  return (
    row.status === "approved" &&
    row.kind === "leave" &&
    !row.new_coach_id &&
    Boolean(row.slot) &&
    !row.slot?.coach_id &&
    !row.slot?.coach_name?.trim()
  );
}

const slotStart = (row: CoachRequestRow) => (row.slot ? lessonStartAt(row.slot.lesson_date, row.slot.start_time).getTime() : Number.MAX_SAFE_INTEGER);

export type CoachQueue = {
  /** rounds whose coach is on leave with nobody named yet */
  needsCoach: CoachRequestRow[];
  /** waiting for a decision, soonest round first */
  pending: CoachRequestRow[];
};

/** Admin queue: pending requests and rounds that still need a coach, for rounds not started yet. */
export function adminCoachQueue(rows: readonly CoachRequestRow[], now: number = Date.now()): CoachQueue {
  const ahead = rows.filter((row) => row.slot && isRequestableSlot(row.slot, now));
  const byStart = (a: CoachRequestRow, b: CoachRequestRow) => slotStart(a) - slotStart(b);
  const needs = new Map<string, CoachRequestRow>();
  for (const row of ahead.filter(needsCoach)) {
    if (!needs.has(row.slot_id)) needs.set(row.slot_id, row);
  }
  return {
    needsCoach: [...needs.values()].sort(byStart),
    pending: ahead.filter((row) => row.status === "pending").sort(byStart),
  };
}

export type CoachFlag = { kind: CoachRequestKind; requestId: string; state: "pending" | "needs_coach" };

/** Per round: a pending request or "needs a coach" (calendar card + slot drawer). Pending wins. */
export function coachRequestFlags(queue: CoachQueue): Record<string, CoachFlag> {
  const flags: Record<string, CoachFlag> = {};
  for (const row of queue.needsCoach) flags[row.slot_id] = { kind: row.kind, requestId: row.id, state: "needs_coach" };
  for (const row of queue.pending) flags[row.slot_id] = { kind: row.kind, requestId: row.id, state: "pending" };
  return flags;
}

/** People who hear about a new coach: seat holders + waitlist (the RPC notifies each once). */
export function learnersToNotify(slot: Pick<CoachRequestSlot, "seats_taken" | "waitlist_count"> | null | undefined) {
  return Math.max(0, slot?.seats_taken ?? 0) + Math.max(0, slot?.waitlist_count ?? 0);
}

/** ?status= keys of the coach portal forms → Thai banner text. */
export const coachRequestStatusMessages: Record<string, string> = {
  "coach-request-cancelled": "ยกเลิกคำขอแล้ว รอบนี้ยังเป็นของคุณ",
  "coach-request-sent": "ส่งคำขอแล้ว รอผู้ดูแลอนุมัติ ระหว่างนี้รอบยังเป็นของคุณ",
};

/** Admin ?status= keys of the request queue. */
export const adminCoachRequestMessages: Record<string, string> = {
  "coach-request-approved": "อนุมัติแล้ว ผู้สอนคนใหม่รับรอบนี้ ผู้เรียนได้รับแจ้งเตือนในแอป",
  "coach-request-failed": "บันทึกการอนุมัติไม่สำเร็จ",
  "coach-request-needs-coach": "อนุมัติลาแล้ว รอบนี้ยังไม่มีผู้สอน เลือกผู้สอนแทนหรือยกเลิกรอบ",
  "coach-request-rejected": "ไม่อนุมัติคำขอแล้ว ผู้สอนเดิมสอนตามเดิม",
  "slot-coach-assigned": "เลือกผู้สอนแล้ว ผู้เรียนได้รับแจ้งเตือนในแอป",
  "slot-coach-missing": "เลือกผู้สอนก่อน",
};

// ---------- bypass preview ----------

/**
 * Sample requests for ?bypass=admin and the coach portal preview: a pending swap and a pending
 * leave of coach A, a leave approved without a replacement (that round shows "ต้องหาผู้สอนแทน",
 * see `applySampleNeedsCoach`), and an older rejected one.
 */
export function sampleCoachRequests(today: string): CoachRequestRow[] {
  const sample = lessonSampleData(today);
  const bySlot = new Map(sample.slots.map((slot) => [slot.id, slot]));
  const at = (days: number, time: string) => lessonStartAt(addDays(today, days), time).toISOString();
  const slotOf = (index: number, patch: Partial<CoachRequestSlot> = {}): CoachRequestSlot => {
    const slot = bySlot.get(sample.slots[index].id) ?? sample.slots[index];
    return { archived_at: null, ...slot, title: slot.title ?? "รอบเรียน", ...patch };
  };
  const row = (n: number, index: number, extra: Partial<CoachRequestRow>): CoachRequestRow => ({
    coach_id: sampleLessonIds.coachA,
    created_at: at(-1, "21:10"),
    decided_at: null,
    decision_note: null,
    id: `00000000-0000-4000-8000-${String(1500 + n).padStart(12, "0")}`,
    kind: "leave",
    new_coach_id: null,
    reason: null,
    slot: slotOf(index),
    slot_id: sample.slots[index].id,
    status: "pending",
    target_coach_id: null,
    ...extra,
  });
  return [
    row(1, 4, { kind: "swap", reason: "ติดประชุมที่สำนักงานใหญ่", target_coach_id: sampleLessonIds.coachB }),
    row(2, 7, { created_at: at(0, "07:45"), reason: "ลาพักร้อน ไปต่างจังหวัด" }),
    row(3, 6, {
      created_at: at(-2, "19:30"),
      decided_at: at(-1, "09:00"),
      reason: "ลาป่วย หมอให้พัก 1 สัปดาห์",
      slot: slotOf(6, { coach_id: null, coach_name: null }),
      status: "approved",
    }),
    row(4, 2, {
      created_at: at(-4, "18:00"),
      decided_at: at(-3, "10:00"),
      decision_note: "ไม่มีผู้สอนว่างช่วงนั้น",
      kind: "swap",
      reason: "ติดธุระครอบครัว",
      status: "rejected",
      target_coach_id: sampleLessonIds.coachB,
    }),
  ];
}

/** The sample round of an approved leave has no coach (as the RPC leaves it). */
export function applySampleNeedsCoach<T extends Pick<LessonSlotRow, "coach_id" | "coach_name" | "id">>(slots: readonly T[], requests: readonly CoachRequestRow[]): T[] {
  const open = new Set(requests.filter(needsCoach).map((row) => row.slot_id));
  return slots.map((slot) => (open.has(slot.id) ? { ...slot, coach_id: null, coach_name: null } : slot));
}
