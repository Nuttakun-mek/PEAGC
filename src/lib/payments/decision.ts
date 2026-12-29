import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from "@/lib/audit";
import { hh69TodayInBangkok } from "@/lib/hh69/calendar";
import { NO_SLIP_REASON_MIN, needsNoSlipReason } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, dbFailureMessages, failureStatus } from "@/lib/supabase/errors";

import { paymentItemTitle } from "./labels";
import { logPaymentError } from "./log";
import { notifyPaymentDecision } from "./notify";
import { type PaymentVerification, readVerification } from "./verification";

/** May decide about money (the same three roles as the database policies on payment_records). */
export const financeRoles = ["platform_owner", "club_admin", "finance_officer"];

export const paymentDecisions = ["approved", "pending", "refunded", "rejected", "review"] as const;
export type PaymentDecisionStatus = (typeof paymentDecisions)[number];

/** Somebody with a finance role; `supabase` is their own client, so RLS decides as well. */
export type FinanceStaff = { clubId: string; supabase: SupabaseClient; userId: string };

/** The columns `decidePayment` needs to know about a payment. */
export const decisionColumns = "id, status, amount, description, member_id, note, purpose, receipt_no, slip_file_id, transferred_at, verification";

export type DecidablePayment = {
  amount: number | string;
  description: string | null;
  id: string;
  member_id: string | null;
  note: string | null;
  purpose: string;
  receipt_no: string | null;
  slip_file_id: string | null;
  status: string;
  transferred_at: string | null;
  verification: unknown;
};

/** The columns `decidePayment` needs to know about the entry (event_registrations) the money is for. */
export const decisionEntryColumns = "id, status, member_id, events(name), event_entries(ref)";

export type DecidableEntry = {
  /** Null for an entry made with one press by a member. */
  event_entries: { ref: string } | null;
  events: { name: string } | null;
  id: string;
  member_id: string | null;
  status: string;
};

export type PaymentDecision = {
  /** Left out = as recorded. */
  amount?: number;
  /** For staff only; the payer never sees it. Left out = as recorded. */
  note?: string | null;
  /** Why the slip was refused, for the payer. */
  reason?: string | null;
  /** Day the money was given back, "2026-12-30". */
  refundedOn?: string | null;
  status: PaymentDecisionStatus;
  transferredAt?: string | null;
};

/**
 * Where a decision about the money moves an entry. Only from these statuses: money and the check
 * of the entrant are two separate things, so an entry that waits for its check, stands in the
 * queue, was cancelled, has checked in or did not come keeps its status, whatever the treasurer
 * decides. (When the check is passed, the database looks at the payment by itself.)
 */
const moves: Record<PaymentDecisionStatus, { from: string[]; to: string } | null> = {
  approved: { from: ["pending_payment", "payment_review", "registered"], to: "paid" },
  pending: { from: ["payment_review", "paid"], to: "pending_payment" },
  refunded: null,
  rejected: { from: ["payment_review", "paid", "registered"], to: "pending_payment" },
  review: { from: ["pending_payment", "paid", "registered"], to: "payment_review" },
};

/** The status an entry has after a decision about its money. */
export function entryStatusAfter(current: string, decision: PaymentDecisionStatus) {
  const move = moves[decision];
  return move?.from.includes(current) ? move.to : current;
}

/** What can go wrong, as the `?status=` keys of the payments page, each with its sentence. */
export const decisionProblems = {
  "approve-needs-reason": `ยังไม่มีสลิป ถ้าจะอนุมัติต้องเขียนเหตุผลอย่างน้อย ${NO_SLIP_REASON_MIN} ตัวอักษร เช่น รับเงินสดหน้างาน`,
  "db-outdated": dbFailureMessages["db-outdated"],
  "payment-taken": "มีคนบันทึกผลของรายการนี้ไปก่อนแล้ว ดูสถานะล่าสุดก่อนทำต่อ",
  "payment-update-failed": "บันทึกผลตรวจไม่สำเร็จ ลองอีกครั้ง",
  "permission-denied": dbFailureMessages["permission-denied"],
  "registration-update-failed": "บันทึกการชำระเงินแล้ว แต่ปรับสถานะผู้สมัครไม่สำเร็จ",
  "slip-duplicate-approved": "บันทึกไม่ได้ สลิปนี้หรือการโอนครั้งนี้ใช้กับอีกรายการไปแล้ว",
} as const;
export type DecisionProblem = keyof typeof decisionProblems;

export type DecisionResult =
  /** `entryStatus`: what the entry is now (null for payments that are not for an event). */
  | { ok: true; entryStatus: string | null; paymentId: string }
  | { ok: false; problem: DecisionProblem };

/** The part of a payment that belongs in the audit log: no names, no bank reference. */
function auditView(payment: DecidablePayment | null, entryStatus: string | null) {
  if (!payment) return { registration_status: entryStatus };
  const { refund, rejection } = readVerification(payment.verification);
  return {
    amount: Number(payment.amount),
    note: payment.note,
    reason: rejection?.reason ?? null,
    receipt_no: payment.receipt_no,
    refunded_on: refund?.refunded_on ?? null,
    registration_status: entryStatus,
    status: payment.status,
    transferred_at: payment.transferred_at,
  };
}

/**
 * The one place where somebody decides about money: the payments page, the entries page and the
 * bank statement all end here. It saves the payment (`payment` null = money without a record yet,
 * such as cash at the desk), moves the entry when it may move, writes the audit line and tells the
 * member. Database triggers do the rest: receipt number, lesson credits, membership year.
 */
export async function decidePayment(
  { clubId, supabase, userId }: FinanceStaff,
  { entry, payment, source }: { entry: DecidableEntry | null; payment: DecidablePayment | null; source: string },
  decision: PaymentDecision,
): Promise<DecisionResult> {
  const { status } = decision;
  const note = (decision.note === undefined ? payment?.note : decision.note)?.trim() || null;
  const hasSlip = Boolean(payment?.slip_file_id);
  if (needsNoSlipReason({ hasSlip, note: note ?? "", status })) return { ok: false, problem: "approve-needs-reason" };

  const now = new Date().toISOString();
  const decided = status === "approved" || status === "rejected";
  const checks = readVerification(payment?.verification);
  const verification: PaymentVerification = {
    ...checks,
    refund: status === "refunded" ? { recorded_at: now, refunded_on: decision.refundedOn ?? hh69TodayInBangkok() } : undefined,
    rejection: status === "rejected" && decision.reason?.trim() ? { at: now, reason: decision.reason.trim() } : undefined,
  };
  const values = {
    amount: decision.amount ?? Number(payment?.amount ?? 0),
    note,
    reviewed_at: decided ? now : null,
    reviewed_by: decided ? userId : null,
    status,
    transferred_at: decision.transferredAt === undefined ? (payment?.transferred_at ?? null) : decision.transferredAt,
    updated_by: userId,
    verification,
  };

  // The status condition: of two people deciding at the same moment only the first one does.
  const write = payment
    ? supabase.from("payment_records").update(values).eq("club_id", clubId).eq("id", payment.id).eq("status", payment.status)
    : supabase.from("payment_records").insert({ ...values, club_id: clubId, created_by: userId, event_registration_id: entry?.id ?? null, member_id: entry?.member_id ?? null, purpose: "event" });
  const { data, error } = await write.select(decisionColumns).maybeSingle();
  if (error) {
    logPaymentError("decision", error);
    // One slip backs one approved payment, one bank transaction one payment: unique indexes.
    if (classifyDbError(error) === "duplicate") return { ok: false, problem: "slip-duplicate-approved" };
    const problem = failureStatus("payment-update-failed", error);
    return { ok: false, problem: problem in decisionProblems ? (problem as DecisionProblem) : "payment-update-failed" };
  }
  if (!data) return { ok: false, problem: "payment-taken" };
  const saved = data as DecidablePayment;

  // The money turned out not to be there after all: its bank statement line is free for another slip
  // again. (Money that was given back did come in, so a refund keeps its line.)
  const cameIn = (value: string | undefined) => value === "approved" || value === "refunded";
  if (cameIn(payment?.status) && !cameIn(status)) {
    const { error: lineError } = await supabase.from("bank_statement_lines").update({ matched_payment_id: null }).eq("club_id", clubId).eq("matched_payment_id", saved.id);
    if (lineError) logPaymentError("free statement line", lineError);
  }

  let entryStatus = entry?.status ?? null;
  let entryFailed = false;
  const move = moves[status];
  if (entry && move && entry.status !== move.to) {
    // Decided by the database at this moment, not by what was read earlier: the check of the
    // entrant may be finished by somebody else right now.
    const { data: moved, error: moveError } = await supabase
      .from("event_registrations")
      .update({ status: move.to, updated_by: userId })
      .eq("club_id", clubId)
      .eq("id", entry.id)
      .in("status", move.from)
      .select("id");
    if (moveError) logPaymentError("entry status", moveError);
    if (moved?.length) entryStatus = move.to;
    entryFailed = Boolean(moveError) || (!moved?.length && move.from.includes(entry.status));
  }

  await recordAudit(supabase, {
    action: "payment.reviewed",
    actorUserId: userId,
    after: auditView(saved, entryStatus),
    before: auditView(payment, entry?.status ?? null),
    clubId,
    entityId: saved.id,
    entityType: "payment_records",
    metadata: { approved_without_slip: status === "approved" && !hasSlip, purpose: saved.purpose, registration_id: entry?.id ?? null, source },
  });

  // Tell the member when the outcome changed.
  if ((status === "approved" || status === "rejected" || status === "refunded") && payment?.status !== status) {
    await notifyPaymentDecision(createAdminClient(), {
      actorUserId: userId,
      amount: Number(saved.amount),
      canSendAgain: !entry || ["payment_review", "pending_payment", "pending_review", "waitlist"].includes(entryStatus ?? ""),
      clubId,
      formEntryId: entry?.event_entries ? entry.id : null,
      itemTitle: paymentItemTitle(saved.purpose, { description: saved.description, eventName: entry?.events?.name }),
      memberId: saved.member_id ?? entry?.member_id ?? null,
      paymentId: saved.id,
      purpose: saved.purpose,
      reason: decision.reason,
      receiptNo: saved.receipt_no,
      status,
    });
  }

  return entryFailed ? { ok: false, problem: "registration-update-failed" } : { entryStatus, ok: true, paymentId: saved.id };
}
