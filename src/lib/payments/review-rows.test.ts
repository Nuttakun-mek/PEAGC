import { describe, expect, it } from "vitest";

import { type ItemPaymentRow, type PaymentRecord, type RegistrationRow, confirmedLine, entryRow, itemRow, reviewStageLabels, reviewStageOrder, sortReviewRows } from "./review-rows";

const today = "2027-01-10";
const slip = (status: string, more: Partial<PaymentRecord> = {}): PaymentRecord => ({
  amount: 1500,
  created_at: "2027-01-05T03:00:00Z",
  id: `pay-${status}`,
  note: null,
  slip_file_id: "file-1",
  status,
  transferred_at: null,
  ...more,
});
const registration = (status: string, payments: PaymentRecord[] | null, more: Partial<RegistrationRow> = {}): RegistrationRow => ({
  created_at: "2027-01-04T03:00:00Z",
  division: "หญิง",
  event_entries: { phone: "0800000001", ref: "ABC123" },
  event_id: "event-1",
  events: { event_date: "2027-01-20", member_price: 1500, name: "คัดตัวทดสอบ", slip_with_entry: true, status: "open", venue: null },
  guest_name: "ทดสอบ หนึ่ง",
  id: "reg-1",
  members: null,
  payment_records: payments,
  status,
  ...more,
});
const stage = (status: string, payments: PaymentRecord[] | null, more?: Partial<RegistrationRow>) => entryRow(registration(status, payments, more), today)?.stage;

describe("entryRow", () => {
  it("shows an entrant without a member record: name, entry number, division, phone", () => {
    const row = entryRow(registration("pending_review", [slip("review", { payer_name: "ผู้โอน แทน", slip_transaction_ref: "REF0009" })]), today);
    expect(row).toMatchObject({ division: "หญิง", expected: 1500, name: "ทดสอบ หนึ่ง", phone: "0800000001", stage: "awaiting_review", title: "คัดตัวทดสอบ", who: "ใบสมัคร ABC123" });
    for (const word of ["abc123", "0800000001", "ผู้โอน แทน", "ref0009"]) expect(row?.searchText).toContain(word);
  });

  it("prefers the member record when the entry belongs to a member", () => {
    const members = { email: null, full_name: "สมาชิก ทดสอบ", member_code: "PEAGC-0001", phone: "0800000002" };
    expect(entryRow(registration("paid", [slip("approved")], { members }), today)).toMatchObject({ name: "สมาชิก ทดสอบ", phone: "0800000002", who: "PEAGC-0001" });
  });

  it("lists a slip to look at also while the entry waits for its check or stands in the queue", () => {
    for (const status of ["pending_review", "waitlist", "payment_review", "checked_in"]) expect(stage(status, [slip("review")]), status).toBe("awaiting_review");
  });

  it("goes by the entry when the payment may not be read", () => {
    expect(stage("payment_review", [])).toBe("awaiting_review");
    expect(stage("paid", [])).toBe("approved");
  });

  it("collects the money that has to go back, with the reason", () => {
    const cancelled = { events: { event_date: "2027-01-20", member_price: 1500, name: "x", status: "cancelled", venue: null } };
    const past = { events: { event_date: "2027-01-09", member_price: 1500, name: "x", status: "completed", venue: null } };
    expect(entryRow(registration("cancelled", [slip("review")]), today)).toMatchObject({ refundCause: "ใบสมัครถูกยกเลิก", stage: "refund_due" });
    expect(entryRow(registration("paid", [slip("approved")], cancelled), today)).toMatchObject({ refundCause: "กิจกรรมถูกยกเลิก", stage: "refund_due" });
    expect(entryRow(registration("waitlist", [slip("approved")], past), today)).toMatchObject({ refundCause: "ไม่ได้ที่นั่งจากคิวสำรอง", stage: "refund_due" });
    expect(stage("cancelled", [slip("refunded")])).toBe("refunded");
    expect(stage("no_show", [slip("approved")], past)).toBe("approved");
  });

  it("leaves out an entry that pays only after its check", () => {
    const later = { events: { event_date: "2027-01-20", member_price: 1500, name: "x", slip_with_entry: false, status: "open", venue: null } };
    expect(entryRow(registration("pending_review", null, later), today)).toBeNull();
    expect(stage("pending_review", null)).toBe("awaiting_payment");
    expect(stage("pending_payment", [], later)).toBe("awaiting_payment");
  });

  it("is about the payment that counts, else about the newest", () => {
    const old = slip("rejected", { created_at: "2027-01-01T00:00:00Z", id: "old" });
    expect(entryRow(registration("payment_review", [old, slip("review")]), today)?.payment?.id).toBe("pay-review");
    expect(entryRow(registration("paid", [slip("approved"), slip("rejected", { created_at: "2027-01-08T00:00:00Z" })]), today)?.payment?.id).toBe("pay-approved");
    expect(entryRow(registration("pending_payment", [old, slip("rejected", { id: "new" })]), today)?.payment?.id).toBe("new");
  });
});

describe("itemRow", () => {
  it("shows what a member paid for", () => {
    const payment: ItemPaymentRow = { ...slip("review"), created_at: "2027-01-05T03:00:00Z", description: "แพ็กเกจ 10 ครั้ง", members: { email: null, full_name: "สมาชิก ทดสอบ", member_code: "PEAGC-0001", phone: null }, purpose: "lesson_package", verification: { expected_amount: 3500 } };
    expect(itemRow(payment)).toMatchObject({ expected: 3500, name: "สมาชิก ทดสอบ", registration: null, stage: "awaiting_review", title: "แพ็กเกจ 10 ครั้ง", who: "PEAGC-0001" });
  });
});

describe("sortReviewRows", () => {
  it("puts slips to check first, who sent first on top, then money to give back, then the newest", () => {
    const row = (id: string, status: string, payments: PaymentRecord[]) => entryRow(registration(status, payments, { id }), today)!;
    const rows = [
      row("paid-old", "paid", [slip("approved", { created_at: "2027-01-01T00:00:00Z" })]),
      row("back", "cancelled", [slip("approved")]),
      row("second", "payment_review", [slip("review", { created_at: "2027-01-07T00:00:00Z" })]),
      row("paid-new", "paid", [slip("approved", { created_at: "2027-01-08T00:00:00Z" })]),
      row("first", "pending_review", [slip("review", { created_at: "2027-01-06T00:00:00Z" })]),
    ];
    expect(sortReviewRows(rows).map((item) => item.registration?.id)).toEqual(["first", "second", "back", "paid-new", "paid-old"]);
  });
});

describe("helpers", () => {
  it("has a label for every stage, once", () => {
    expect([...reviewStageOrder].sort()).toEqual(Object.keys(reviewStageLabels).sort());
  });

  it("reads the confirmed line in both shapes the database client returns", () => {
    const line = { amount: "1500.00", booked_at: "2027-01-05T03:00:00Z", has_time: true };
    for (const embed of [line, [line]]) expect(confirmedLine(slip("approved", { bank_statement_lines: embed }))).toEqual({ amount: 1500, bookedAt: "2027-01-05T03:00:00Z", hasTime: true });
    for (const embed of [null, [], undefined]) expect(confirmedLine(slip("approved", { bank_statement_lines: embed }))).toBeNull();
    expect(confirmedLine(null)).toBeNull();
  });
});
