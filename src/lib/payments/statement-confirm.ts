import "server-only";

import { type DecidableEntry, type DecidablePayment, type DecisionProblem, type FinanceStaff, decidePayment, decisionColumns, decisionEntryColumns } from "./decision";
import { logPaymentError } from "./log";

export type ConfirmProblem = DecisionProblem | "line-taken";

const SOURCE = "admin.bank_statement";

/**
 * This line of the bank statement is this payment. The line is claimed first, and only when it is
 * still free, so two people working at the same time cannot use one transfer twice; then a slip
 * that waits for a decision is accepted. A payment that was accepted before only gets its line.
 */
export async function confirmPair(staff: FinanceStaff, { entry, lineId, payment }: { entry: DecidableEntry | null; lineId: string; payment: DecidablePayment }): Promise<ConfirmProblem | null> {
  const lines = () => staff.supabase.from("bank_statement_lines");
  const { data: claimed, error } = await lines()
    .update({ matched_at: new Date().toISOString(), matched_by: staff.userId, matched_payment_id: payment.id })
    .eq("club_id", staff.clubId)
    .eq("id", lineId)
    .eq("amount", payment.amount)
    .is("matched_payment_id", null)
    .select("id");
  if (error) logPaymentError("claim statement line", error);
  if (error || !claimed?.length) return "line-taken";
  if (payment.status !== "review") return null;

  const result = await decidePayment(staff, { entry, payment, source: SOURCE }, { status: "approved" });
  // The money is recorded even when the entry could not be moved; everything else did not happen.
  if (result.ok || result.problem === "registration-update-failed") return result.ok ? null : result.problem;
  const { error: freeError } = await lines().update({ matched_payment_id: null }).eq("club_id", staff.clubId).eq("id", lineId).eq("matched_payment_id", payment.id);
  if (freeError) logPaymentError("free statement line", freeError);
  return result.problem;
}

type MatchedLine = {
  matched_at: string;
  payment_records: (DecidablePayment & { event_registrations: DecidableEntry | null; reviewed_at: string | null }) | null;
};

/**
 * Takes a pair apart. A slip that was accepted through this pair waits for a decision again; one
 * that a person had accepted before keeps its status.
 */
export async function undoPair(staff: FinanceStaff, lineId: string): Promise<ConfirmProblem | null> {
  const { data, error } = await staff.supabase
    .from("bank_statement_lines")
    .select(`matched_at, payment_records(${decisionColumns}, reviewed_at, event_registrations(${decisionEntryColumns}))`)
    .eq("club_id", staff.clubId)
    .eq("id", lineId)
    .maybeSingle();
  if (error) logPaymentError("undo pair", error);
  const line = data as unknown as MatchedLine | null;
  const payment = line?.payment_records;
  if (!line || !payment) return "line-taken";

  if (payment.status === "approved" && payment.reviewed_at && Date.parse(payment.reviewed_at) >= Date.parse(line.matched_at)) {
    // Taking the approval back frees the line as well.
    const result = await decidePayment(staff, { entry: payment.event_registrations, payment, source: SOURCE }, { status: "review" });
    return result.ok ? null : result.problem;
  }
  const { error: freeError } = await staff.supabase.from("bank_statement_lines").update({ matched_payment_id: null }).eq("club_id", staff.clubId).eq("id", lineId);
  if (freeError) logPaymentError("undo pair", freeError);
  return freeError ? "payment-update-failed" : null;
}
