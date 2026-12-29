import "server-only";

import { formatBaht } from "@/lib/display";

import { type DecidableEntry, type DecidablePayment, type FinanceStaff, decidePayment, decisionColumns, decisionProblems } from "./decision";
import { logPaymentError } from "./log";

type EntryPaymentRow = DecidablePayment & { event_registrations: DecidableEntry & { events: { member_price: number | string; name: string } | null } };

/**
 * Decides about the slip an entrant sent, from the entries page: the newest payment in review of
 * that entry. Staff need a finance role (their own client is used, so the database checks it too).
 * Same checks, audit line and notice as the payments page. When the recorded amount is not the
 * event's fee nothing is approved here: the payments page has the fields to sort that out.
 * `note` is what staff write down; when refusing, it is also the reason the entrant reads.
 */
export async function decideEntryPayment(
  staff: FinanceStaff,
  { decision, note, registrationId }: { decision: "approve" | "reject"; note?: string; registrationId: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = await staff.supabase
    .from("payment_records")
    .select(`${decisionColumns}, event_registrations!inner(id, status, member_id, events(name, member_price), event_entries(ref))`)
    .eq("club_id", staff.clubId)
    .eq("event_registration_id", registrationId)
    .eq("status", "review")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logPaymentError("entry decision", error);
    return { message: decisionProblems["payment-update-failed"], ok: false };
  }
  if (!data) return { message: "ไม่มีสลิปรอตรวจของใบสมัครนี้ อาจมีคนตรวจไปแล้ว", ok: false };

  const payment = data as unknown as EntryPaymentRow;
  const entry = payment.event_registrations;
  const amount = Number(payment.amount);
  const fee = Number(entry.events?.member_price ?? 0);
  if (decision === "approve" && amount !== fee) {
    return { message: `ยอดที่บันทึกไว้ ${formatBaht(amount)} ไม่ตรงกับค่าสมัคร ${formatBaht(fee)} ตรวจยอดและอนุมัติที่หน้า “ตรวจสลิป”`, ok: false };
  }

  const result = await decidePayment(
    staff,
    { entry, payment, source: "admin.event_entries" },
    { note: note || undefined, reason: decision === "reject" ? note : null, status: decision === "approve" ? "approved" : "rejected" },
  );
  return result.ok ? { ok: true } : { message: decisionProblems[result.problem], ok: false };
}
