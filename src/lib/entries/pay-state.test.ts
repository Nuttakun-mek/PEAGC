import { describe, expect, it } from "vitest";

import { needsRefund } from "../payments/refund";
import { type EntryPayInput, entryPay } from "./pay-state";

type Payment = { id: string; status: string };

const base: EntryPayInput<Payment> = {
  eventDate: "2027-01-20",
  eventStatus: "open",
  fee: 1500,
  payments: [],
  registrationStatus: "pending_review",
  slipWithEntry: true,
  today: "2027-01-10",
};
const pay = (entry: Partial<EntryPayInput<Payment>>, ...statuses: string[]) =>
  entryPay({ ...base, payments: statuses.map((status, index) => ({ id: `p${index + 1}`, status })), ...entry });

describe("entryPay", () => {
  it("has nothing to say about an event without a fee", () => {
    for (const registrationStatus of ["registered", "pending_review", "waitlist"]) {
      expect(pay({ fee: 0, registrationStatus })).toEqual({ canSend: false, payment: null, state: "none" });
    }
  });

  it("asks for the slip while the entry is being checked, when the slip belongs to the form", () => {
    expect(pay({})).toMatchObject({ canSend: true, state: "payable" });
    expect(pay({ slipWithEntry: false })).toMatchObject({ canSend: false, state: "waiting" });
  });

  it("asks for the money after the check, and not from people in the queue", () => {
    expect(pay({ registrationStatus: "pending_payment", slipWithEntry: false })).toMatchObject({ canSend: true, state: "payable" });
    expect(pay({ registrationStatus: "waitlist" })).toMatchObject({ canSend: false, state: "waiting" });
  });

  it("keeps the slip and the check of the entrant apart", () => {
    for (const registrationStatus of ["pending_review", "payment_review", "waitlist"]) {
      expect(pay({ registrationStatus }, "review")).toMatchObject({ canSend: false, payment: { id: "p1" }, state: "checking" });
    }
    expect(pay({ registrationStatus: "pending_review" }, "approved")).toMatchObject({ canSend: false, state: "accepted" });
    expect(pay({ registrationStatus: "paid" }, "approved")).toMatchObject({ state: "accepted" });
  });

  it("takes a new slip after a refusal, also before the check is done and after the day", () => {
    for (const registrationStatus of ["pending_review", "pending_payment", "payment_review", "checked_in"]) {
      expect(pay({ registrationStatus, slipWithEntry: false }, "rejected")).toMatchObject({ canSend: true, state: "refused" });
    }
    expect(pay({ eventStatus: "completed", registrationStatus: "checked_in", today: "2027-01-25" }, "rejected")).toMatchObject({ canSend: true, state: "refused" });
  });

  it("does not take a new slip from the queue, a cancelled entry or a cancelled event", () => {
    expect(pay({ registrationStatus: "waitlist" }, "rejected")).toMatchObject({ canSend: false, state: "refused" });
    expect(pay({ registrationStatus: "cancelled" }, "rejected")).toMatchObject({ canSend: false, state: "refused" });
    expect(pay({ eventStatus: "cancelled", registrationStatus: "pending_payment" }, "rejected")).toMatchObject({ canSend: false, state: "refused" });
  });

  it("says that money comes back when the entry does not take part", () => {
    for (const status of ["review", "approved"]) {
      expect(pay({ registrationStatus: "cancelled" }, status)).toMatchObject({ canSend: false, state: "refund-due" });
      expect(pay({ eventStatus: "cancelled", registrationStatus: "paid" }, status)).toMatchObject({ state: "refund-due" });
      expect(pay({ registrationStatus: "waitlist", today: "2027-01-21" }, status)).toMatchObject({ state: "refund-due" });
    }
    // On the day itself somebody may still get the place.
    expect(pay({ registrationStatus: "waitlist", today: "2027-01-20" }, "approved")).toMatchObject({ state: "accepted" });
  });

  it("says once that the money was given back, and asks again only when the entry still has to pay", () => {
    expect(pay({ registrationStatus: "cancelled" }, "refunded")).toMatchObject({ canSend: false, state: "refunded" });
    expect(pay({ registrationStatus: "paid" }, "refunded")).toMatchObject({ canSend: false, state: "refunded" });
    expect(pay({ registrationStatus: "pending_payment" }, "refunded")).toMatchObject({ canSend: true, payment: { status: "refunded" }, state: "payable" });
  });

  it("looks at the slip that counts, not only at the newest one", () => {
    expect(pay({ registrationStatus: "paid" }, "rejected", "approved")).toMatchObject({ payment: { id: "p2" }, state: "accepted" });
    expect(pay({ registrationStatus: "payment_review" }, "rejected", "review")).toMatchObject({ payment: { id: "p2" }, state: "checking" });
  });

  it("asks for nothing more once the event is over or the entry has ended", () => {
    expect(pay({ registrationStatus: "pending_payment", today: "2027-01-21" })).toMatchObject({ state: "none" });
    expect(pay({ eventStatus: "cancelled", registrationStatus: "pending_payment" })).toMatchObject({ state: "none" });
    expect(pay({ registrationStatus: "cancelled" })).toMatchObject({ state: "none" });
    expect(pay({ registrationStatus: "no_show" })).toMatchObject({ state: "none" });
  });
});

describe("needsRefund", () => {
  const paid = { entryStatus: "paid", eventDate: "2027-01-20", eventStatus: "open", paymentStatus: "approved", today: "2027-01-10" };

  it("is about money that came in for somebody who does not take part", () => {
    expect(needsRefund(paid)).toBe(false);
    expect(needsRefund({ ...paid, entryStatus: "cancelled" })).toBe(true);
    expect(needsRefund({ ...paid, eventStatus: "cancelled" })).toBe(true);
    expect(needsRefund({ ...paid, entryStatus: "waitlist" })).toBe(false);
    expect(needsRefund({ ...paid, entryStatus: "waitlist", today: "2027-01-21" })).toBe(true);
  });

  it("is over once the money was given back, and never started without a slip", () => {
    for (const paymentStatus of ["refunded", "rejected", "pending"]) {
      expect(needsRefund({ ...paid, entryStatus: "cancelled", paymentStatus })).toBe(false);
    }
  });

  it("leaves a player who did not come alone", () => {
    expect(needsRefund({ ...paid, entryStatus: "no_show", today: "2027-01-21" })).toBe(false);
  });
});
