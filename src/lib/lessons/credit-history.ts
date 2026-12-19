// Member credit history (lesson_credit_txns, readable by the member through RLS) and the rule for
// cancelling an unpaid package order (cancel_lesson_package_order). Pure; tested in
// credit-history.test.ts.
import { formatThaiDateShort, formatThaiTime } from "../display";
import { lessonCreditReasonLabels } from "./labels";
import type { LessonCreditReason } from "./types";

export type CreditHistorySlot = { lesson_date: string; start_time: string; title: string | null };

export type CreditHistoryRow = {
  booking_id: string | null;
  created_at: string;
  delta: number;
  enrollment_id: string;
  id: string;
  note: string | null;
  reason: LessonCreditReason;
  /** round of the booking behind the row (booking / refund / closure / late cancel) */
  slot: CreditHistorySlot | null;
};

export type CreditHistoryEntry = CreditHistoryRow & {
  /** credits left in the package right after this row */
  balanceAfter: number;
  detail: string | null;
  label: string;
};

/** Select for `lesson_credit_txns` with the round of the booking (members can read both). */
export const creditHistoryColumns =
  "id, enrollment_id, delta, reason, note, booking_id, created_at, lesson_bookings(lesson_slots(title, lesson_date, start_time))";

/** "จองรอบเรียน" + "กอล์ฟพื้นฐาน อ. 1 ธ.ค. 69 16:30 น." (or the staff note for adjustments). */
export function creditHistoryText(row: Pick<CreditHistoryRow, "note" | "reason" | "slot">) {
  const label = lessonCreditReasonLabels[row.reason] ?? "ปรับเครดิต";
  if (row.slot) {
    const when = `${formatThaiDateShort(row.slot.lesson_date)} ${formatThaiTime(row.slot.start_time)}`;
    return { detail: row.slot.title ? `${row.slot.title} ${when}` : when, label };
  }
  // purchase rows carry the package name as the note: already the card title
  const note = row.reason === "purchase" ? null : row.note?.trim() || null;
  return { detail: note, label };
}

/** Rows per package, newest first, each with the balance after it (oldest → newest running sum). */
export function creditHistoryByEnrollment(rows: readonly CreditHistoryRow[]) {
  const grouped = new Map<string, CreditHistoryRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.enrollment_id) ?? [];
    list.push(row);
    grouped.set(row.enrollment_id, list);
  }
  const result = new Map<string, CreditHistoryEntry[]>();
  for (const [enrollmentId, list] of grouped) {
    const ordered = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    let balance = 0;
    const entries = ordered.map((row) => {
      balance += row.delta;
      return { ...row, balanceAfter: balance, ...creditHistoryText(row) };
    });
    result.set(enrollmentId, entries.reverse());
  }
  return result;
}

type RawSlot = { lesson_date?: string | null; start_time?: string | null; title?: string | null };
type RawBooking = { lesson_slots?: RawSlot | RawSlot[] | null };

export type RawCreditHistoryRow = Omit<CreditHistoryRow, "slot"> & { lesson_bookings?: RawBooking | RawBooking[] | null };

const firstOf = <T,>(value: T | T[] | null | undefined) => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));

/** PostgREST row (embedded booking → round) → CreditHistoryRow. */
export function toCreditHistoryRow(row: RawCreditHistoryRow): CreditHistoryRow {
  const { lesson_bookings: booking, ...rest } = row;
  const slot = firstOf(firstOf(booking)?.lesson_slots);
  return {
    ...rest,
    delta: Number(rest.delta),
    slot: slot?.lesson_date && slot.start_time ? { lesson_date: slot.lesson_date, start_time: slot.start_time, title: slot.title ?? null } : null,
  };
}

export type OrderPayment = { hasSlip: boolean; status: string } | null | undefined;

/**
 * The member may cancel a package order while it waits for payment and no slip was sent (same
 * rule as cancel_lesson_package_order). A slip under review, approved or rejected stays with staff.
 */
export function canCancelPackageOrder(enrollmentStatus: string, payment: OrderPayment) {
  if (enrollmentStatus !== "pending_payment") return false;
  if (!payment) return true;
  return payment.status === "pending" && !payment.hasSlip;
}
