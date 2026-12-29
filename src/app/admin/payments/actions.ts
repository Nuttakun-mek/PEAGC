"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { fromBangkokInputValue } from "@/lib/lessons/booking";
import { isUuid } from "@/lib/lessons/admin";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import {
  type DecidableEntry,
  type DecidablePayment,
  type PaymentDecisionStatus,
  decidePayment,
  decisionColumns,
  decisionEntryColumns,
  decisionProblems,
  financeRoles,
  paymentDecisions,
} from "@/lib/payments/decision";
import { logPaymentError } from "@/lib/payments/log";

const PATH = "/admin/payments";

/** Why nothing was saved, for the form that stays open with everything typed in it. */
export type PaymentReviewProblem = { field?: "amount" | "note" | "reason"; message: string };

/**
 * Saves what a treasurer decides about one payment of any purpose. The rules, the audit line, the
 * notice and where the entry moves are in `decidePayment`; this reads the form and goes back to the
 * list. What the person can still correct is answered in place.
 */
export async function updatePaymentReview(formData: FormData): Promise<PaymentReviewProblem> {
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  const registrationId = text("registrationId");
  const paymentId = text("paymentId");
  const status = text("paymentStatus") as PaymentDecisionStatus;
  const amount = formData.has("amount") ? Number(text("amount") || "x") : undefined;
  const refundedOn = text("refundedOn");

  const gone = "ไม่พบรายการนี้แล้ว โหลดหน้าใหม่แล้วลองอีกครั้ง";
  if ((registrationId && !isUuid(registrationId)) || (paymentId && !isUuid(paymentId)) || (!registrationId && !paymentId) || !paymentDecisions.includes(status)) return { message: gone };
  if (amount !== undefined && !(amount >= 0)) return { field: "amount", message: "ใส่ยอดที่ได้รับเป็นตัวเลข เช่น 1500" };
  if (status === "rejected" && !text("reason")) return { field: "reason", message: "บอกเหตุผลให้ผู้โอนรู้ว่าต้องแก้อะไร" };

  const { clubId, supabase, userId } = await requireStaffClub(financeRoles, PATH);
  const [registrationResult, paymentResult] = await Promise.all([
    registrationId
      ? supabase.from("event_registrations").select(`${decisionEntryColumns}, payment_records(id)`).eq("club_id", clubId).eq("id", registrationId).maybeSingle()
      : null,
    paymentId ? supabase.from("payment_records").select(`${decisionColumns}, event_registration_id`).eq("club_id", clubId).eq("id", paymentId).maybeSingle() : null,
  ]);
  const error = registrationResult?.error ?? paymentResult?.error;
  if (error) logPaymentError("review", error);
  const registration = (registrationResult?.data ?? null) as unknown as (DecidableEntry & { payment_records: Array<{ id: string }> }) | null;
  const payment = (paymentResult?.data ?? null) as unknown as (DecidablePayment & { event_registration_id: string | null }) | null;
  if ((registrationId && !registration) || (paymentId && !payment) || (payment && (payment.event_registration_id ?? "") !== registrationId)) return { message: gone };
  if (!payment && registration?.payment_records.length) return { message: "ผู้สมัครเพิ่งส่งสลิปเข้ามา โหลดหน้าใหม่แล้วตรวจจากสลิป" };

  const result = await decidePayment(
    { clubId, supabase, userId },
    { entry: registration, payment, source: "admin.payments" },
    {
      amount,
      note: text("note"),
      reason: text("reason") || null,
      refundedOn: /^\d{4}-\d{2}-\d{2}$/.test(refundedOn) ? refundedOn : null,
      status,
      // The picker carries no zone; people type Bangkok time.
      transferredAt: formData.has("transferredAt") ? fromBangkokInputValue(text("transferredAt")) : undefined,
    },
  );
  // Saved in part, or decided by somebody else: the page has to show the new state.
  const stale = !result.ok && (result.problem === "payment-taken" || result.problem === "registration-update-failed");
  if (!result.ok && !stale) return { field: result.problem === "approve-needs-reason" ? "note" : undefined, message: decisionProblems[result.problem] };

  // An entry that keeps its status although the money is accepted says so, each status with its own sentence.
  const kept = result.ok && status === "approved" && result.entryStatus && result.entryStatus !== "paid" ? `-${result.entryStatus}` : "";
  const query = new URLSearchParams({ status: result.ok ? `payment-${status}${kept}` : result.problem });
  for (const key of ["event", "purpose", "q", "stage"]) if (text(`keep-${key}`)) query.set(key, text(`keep-${key}`));
  // Saved: back to the top of the list, where the next slip waits. Otherwise the row opens again.
  if (stale) query.set(registrationId ? "registration" : "payment", registrationId || paymentId);
  redirect(`${PATH}?${query}#${!stale ? "payments-list" : registrationId ? `registration-${registrationId}` : `payment-${paymentId}`}`);
}
