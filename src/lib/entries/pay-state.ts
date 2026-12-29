// Where the money of one entry stands, for the entrant's own page and for the action behind its
// slip form: both ask the same question, so nobody can send what the page does not offer.

import { needsRefund } from "../payments/refund";

export type EntryPayState =
  /** Nothing to say: no fee, or the entry ended before any money moved. */
  | "none"
  /** A place later, or a check first: do not transfer yet. */
  | "waiting"
  | "payable"
  | "checking"
  | "accepted"
  | "refused"
  | "refund-due"
  | "refunded";

export type EntryPayInput<P extends { status: string }> = {
  /** Bangkok date of the event, "2026-12-30". */
  eventDate: string;
  eventStatus: string;
  fee: number;
  /** payment_records of the entry, newest first. */
  payments: readonly P[];
  registrationStatus: string;
  /** events.slip_with_entry: the slip belongs to the entry form, so it can be sent before the check is done. */
  slipWithEntry: boolean;
  /** Bangkok date of today. */
  today: string;
};

/** The entry is still counted in: neither ended nor waiting for a place. */
const takesPart = (status: string) => !["cancelled", "no_show", "waitlist"].includes(status);

/**
 * `payment` is the one the state is about; `canSend` says whether a slip may be sent now.
 * Money and eligibility are two separate checks, so a slip can wait, be accepted or be refused
 * while the entry itself is still being checked.
 */
export function entryPay<P extends { status: string }>(entry: EntryPayInput<P>): { canSend: boolean; payment: P | null; state: EntryPayState } {
  const { eventDate, eventStatus, payments, registrationStatus: status, today } = entry;
  const live = payments.find((payment) => payment.status === "approved") ?? payments.find((payment) => payment.status === "review");
  if (live) {
    const back = needsRefund({ entryStatus: status, eventDate, eventStatus, paymentStatus: live.status, today });
    return { canSend: false, payment: live, state: back ? "refund-due" : live.status === "approved" ? "accepted" : "checking" };
  }

  const last = payments.find((payment) => payment.status === "rejected" || payment.status === "refunded") ?? null;
  const running = eventStatus === "open" || eventStatus === "closed" || eventStatus === "completed";
  if (last?.status === "rejected") {
    // Who took part still owes the fee, also on the day itself and after it.
    return { canSend: entry.fee > 0 && running && takesPart(status), payment: last, state: "refused" };
  }

  const asked = status === "pending_payment" || status === "payment_review" || (status === "pending_review" && entry.slipWithEntry);
  const ahead = entry.fee > 0 && running && eventStatus !== "completed" && eventDate >= today;
  if (ahead && asked) return { canSend: true, payment: last, state: "payable" };
  if (last) return { canSend: false, payment: last, state: "refunded" };
  return { canSend: false, payment: null, state: ahead && (status === "pending_review" || status === "waitlist") ? "waiting" : "none" };
}
