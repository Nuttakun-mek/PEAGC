// The list of the payments page: entries of events and everything else people pay for, as rows of
// one shape with the stage the money is in. Pure; the page reads the database and draws the rows.

import { formatThaiDateShort, orUnset } from "../display";
import { type PaymentStage, paymentRecordStage, paymentStage, paymentStageLabels } from "../payments";
import { type PaymentPurpose, isPaymentPurpose, paymentItemTitle, paymentPurposeLabels } from "./labels";
import { needsRefund } from "./refund";
import { readVerification } from "./verification";

/** The stages of a payment, and money that has to go back (it comes before every other stage). */
export type ReviewStage = PaymentStage | "refund_due";

export const reviewStageLabels: Record<ReviewStage, string> = { ...paymentStageLabels, refund_due: "ต้องคืนเงิน" };

/** In the order the treasurer's work comes first. */
export const reviewStageOrder: ReviewStage[] = ["awaiting_review", "refund_due", "awaiting_payment", "rejected", "approved", "refunded", "waitlist", "not_required"];

type StatementLineRow = { amount: number | string; booked_at: string; has_time: boolean };

export type PaymentRecord = {
  amount: number;
  bank_statement_lines?: StatementLineRow | StatementLineRow[] | null;
  created_at?: string;
  description?: string | null;
  files?: { deleted_at?: string | null; mime_type: string | null; object_path: string | null } | null;
  id: string;
  note: string | null;
  payer_name?: string | null;
  purpose?: string | null;
  receipt_no?: string | null;
  slip_file_id: string | null;
  slip_transaction_ref?: string | null;
  status: string;
  transferred_at: string | null;
  verification?: unknown;
};

type MemberInfo = { email: string | null; full_name: string; member_code: string | null; phone: string | null };

export type RegistrationRow = {
  created_at: string;
  division?: string | null;
  event_entries?: { phone: string; ref: string } | null;
  event_id: string;
  events: { event_date: string; member_price: number; name: string; slip_with_entry?: boolean; status: string; venue: string | null } | null;
  guest_name: string | null;
  id: string;
  members: MemberInfo | null;
  payment_records: PaymentRecord[] | null;
  status: string;
};

export type ItemPaymentRow = PaymentRecord & { created_at: string; members: MemberInfo | null; purpose: string };

/** One line of the list, whatever the money is for. */
export type ReviewRow = {
  anchor: string;
  /** When the slip came in, or the entry when there is none. */
  createdAt: string;
  division: string | null;
  email: string | null;
  eventId: string | null;
  expected: number;
  name: string;
  payment: PaymentRecord | null;
  phone: string | null;
  purpose: PaymentPurpose;
  /** Why the money goes back. */
  refundCause: string | null;
  registration: { id: string; status: string } | null;
  searchText: string;
  stage: ReviewStage;
  subtitle: string;
  title: string;
  /** Member code or entry number, else what kind of player this is. */
  who: string;
};

const searchable = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" ").toLowerCase();

/** The payment an entry's row is about: one that counts, else the newest. */
function currentPayment(payments: PaymentRecord[] | null) {
  // PostgREST does not order embedded rows, so pick the newest explicitly.
  const newest = [...(payments ?? [])].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  return newest.find((payment) => payment.status === "approved" || payment.status === "review") ?? newest[0] ?? null;
}

/** An entry of an event; null while nobody has to do anything about its money. */
export function entryRow(registration: RegistrationRow, today: string): ReviewRow | null {
  const { event_entries: entry, events: event, members: member, status } = registration;
  const payment = currentPayment(registration.payment_records);
  // Paying comes after the check of the entrant, and that is not done yet.
  if (!payment && status === "pending_review" && !event?.slip_with_entry) return null;

  const back = Boolean(payment && event && needsRefund({ entryStatus: status, eventDate: event.event_date, eventStatus: event.status, paymentStatus: payment.status, today }));
  const stage: ReviewStage = back
    ? "refund_due"
    : // A slip is looked at on its own, also of somebody in the queue or before the check. Without a
      // payment to see (staff who may not read payments), the entry itself says that one waits.
      (payment?.status === "review" && payment.slip_file_id) || (!payment && status === "payment_review")
      ? "awaiting_review"
      : paymentStage({ payment, price: event?.member_price, registrationStatus: status });
  return {
    anchor: `registration-${registration.id}`,
    createdAt: payment?.created_at ?? registration.created_at,
    division: registration.division ?? null,
    email: member?.email ?? null,
    eventId: registration.event_id,
    expected: Number(event?.member_price ?? 0),
    name: member?.full_name ?? registration.guest_name ?? "ผู้สมัคร",
    payment,
    phone: member?.phone ?? entry?.phone ?? null,
    purpose: "event",
    refundCause: !back ? null : event?.status === "cancelled" ? "กิจกรรมถูกยกเลิก" : status === "cancelled" ? "ใบสมัครถูกยกเลิก" : "ไม่ได้ที่นั่งจากคิวสำรอง",
    registration: { id: registration.id, status },
    searchText: searchable(event?.name, event?.venue, member?.full_name, member?.member_code, member?.phone, member?.email, registration.guest_name, entry?.ref, entry?.phone, payment?.payer_name, payment?.receipt_no, payment?.slip_transaction_ref),
    stage,
    subtitle: `${formatThaiDateShort(event?.event_date)} · ${orUnset(event?.venue)}`,
    title: orUnset(event?.name),
    who: member?.member_code ?? (entry ? `ใบสมัคร ${entry.ref}` : member ? "สมาชิก" : "ผู้เล่นรับเชิญ"),
  };
}

/** A lesson package, the yearly fee or anything else that is not an event. */
export function itemRow(payment: ItemPaymentRow): ReviewRow {
  const purpose: PaymentPurpose = isPaymentPurpose(payment.purpose) ? payment.purpose : "other";
  const member = payment.members;
  return {
    anchor: `payment-${payment.id}`,
    createdAt: payment.created_at,
    division: null,
    email: member?.email ?? null,
    eventId: null,
    expected: Number(readVerification(payment.verification).expected_amount ?? payment.amount ?? 0),
    name: member?.full_name ?? "สมาชิก",
    payment,
    phone: member?.phone ?? null,
    purpose,
    refundCause: null,
    registration: null,
    searchText: searchable(payment.description, member?.full_name, member?.member_code, member?.phone, member?.email, payment.payer_name, payment.receipt_no, payment.slip_transaction_ref),
    stage: paymentRecordStage(payment),
    subtitle: `${paymentPurposeLabels[purpose]} · ${formatThaiDateShort(payment.created_at)}`,
    title: paymentItemTitle(purpose, { description: payment.description }),
    who: member?.member_code ?? "สมาชิก",
  };
}

/** What waits for the treasurer stands on top, who sent first comes first; the rest is newest first. */
export function sortReviewRows(rows: ReviewRow[]) {
  const urgent = (row: ReviewRow) => (row.stage === "awaiting_review" ? 0 : row.stage === "refund_due" ? 1 : 2);
  return [...rows].sort((a, b) => urgent(a) - urgent(b) || (urgent(a) < 2 ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt)));
}

/** The statement line a payment was confirmed with, or null. */
export function confirmedLine(payment: PaymentRecord | null) {
  const line = [payment?.bank_statement_lines].flat()[0];
  return line ? { amount: Number(line.amount), bookedAt: line.booked_at, hasTime: line.has_time } : null;
}
