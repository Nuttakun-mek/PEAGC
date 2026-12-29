import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DecidableEntry, DecidablePayment } from "./decision";
import { type TestRow, testDb } from "./test-db";

vi.mock("server-only", () => ({}));
const admin = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin.client }));

const { decidePayment, entryStatusAfter } = await import("./decision");
const { decideEntryPayment } = await import("./entry-decision");

const clubId = "club-1";
const userId = "treasurer-1";

/** One entry with a slip in review, and the tables a decision writes to. */
function setup({ entry = "payment_review", form = true, payment = {}, fee = 1200 }: { entry?: string; fee?: number; form?: boolean; payment?: TestRow } = {}) {
  const registration: TestRow = { club_id: clubId, event_entries: form ? { ref: "ABC123" } : null, events: { member_price: fee, name: "คัดตัวทดสอบ" }, id: "reg-1", member_id: "member-1", status: entry };
  const slip: TestRow = {
    amount: 1200,
    club_id: clubId,
    created_at: "2026-12-30T03:00:00Z",
    description: null,
    event_registration_id: "reg-1",
    event_registrations: registration,
    id: "pay-1",
    member_id: "member-1",
    note: null,
    purpose: "event",
    receipt_no: null,
    slip_file_id: "file-1",
    slip_transaction_ref: "REF0001",
    status: "review",
    transferred_at: "2026-12-30T02:45:00Z",
    verification: { expected_amount: 1200, qr: { state: "read" } },
    ...payment,
  };
  const db = testDb(
    { audit_logs: [], bank_statement_lines: [], event_registrations: [registration], member_notifications: [], payment_records: [slip] },
    {
      beforeWrite(table, row, others) {
        if (table !== "payment_records") return;
        // The two things the database does by itself: receipt numbers, and one transaction = one payment.
        if (row.status === "approved" && !row.receipt_no) row.receipt_no = "RC2569-000001";
        const taken = others.some((other) => other.slip_transaction_ref && other.slip_transaction_ref === row.slip_transaction_ref && other.status !== "rejected");
        if (taken && row.status !== "rejected") return { code: "23505", message: "duplicate key value violates unique constraint" };
      },
    },
  );
  admin.client = db.client;
  const staff = { clubId, supabase: db.client, userId };
  const read = () => ({ audit: db.rows("audit_logs"), entry: db.rows("event_registrations")[0].status, notices: db.rows("member_notifications"), payment: db.rows("payment_records")[0] });
  const decide = (decision: Parameters<typeof decidePayment>[2]) =>
    decidePayment(
      staff,
      // Copies: what the page read before somebody decided.
      { entry: { ...registration } as unknown as DecidableEntry, payment: { ...slip } as unknown as DecidablePayment, source: "test" },
      decision,
    );
  return { db, decide, read, staff };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("entryStatusAfter", () => {
  it("moves an entry between waiting for payment, slip in review and paid", () => {
    expect(entryStatusAfter("pending_payment", "approved")).toBe("paid");
    expect(entryStatusAfter("payment_review", "approved")).toBe("paid");
    expect(entryStatusAfter("payment_review", "rejected")).toBe("pending_payment");
    expect(entryStatusAfter("paid", "rejected")).toBe("pending_payment");
    expect(entryStatusAfter("paid", "review")).toBe("payment_review");
    expect(entryStatusAfter("payment_review", "pending")).toBe("pending_payment");
  });

  it("never moves one that is cancelled, in the queue, not checked yet, checked in or did not come", () => {
    for (const status of ["pending_review", "waitlist", "cancelled", "no_show", "checked_in"]) {
      for (const decision of ["approved", "pending", "refunded", "rejected", "review"] as const) expect(entryStatusAfter(status, decision)).toBe(status);
    }
  });

  it("leaves the entry alone when money is given back", () => {
    expect(entryStatusAfter("paid", "refunded")).toBe("paid");
  });
});

describe("decidePayment", () => {
  it("approves: payment, entry, audit line and one notice with the receipt number", async () => {
    const { decide, read } = setup();
    expect(await decide({ status: "approved" })).toEqual({ entryStatus: "paid", ok: true, paymentId: "pay-1" });
    const { audit, entry, notices, payment } = read();
    expect(entry).toBe("paid");
    expect(payment).toMatchObject({ receipt_no: "RC2569-000001", reviewed_by: userId, status: "approved" });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "payment.reviewed", actor_user_id: userId, after_data: { registration_status: "paid", status: "approved" }, before_data: { registration_status: "payment_review", status: "review" } });
    expect(notices).toHaveLength(1);
    expect(String(notices[0].body)).toContain("RC2569-000001");
  });

  it("the old bug: approving the money of a cancelled entry does not bring the entry back", async () => {
    for (const status of ["cancelled", "waitlist", "pending_review", "checked_in", "no_show"]) {
      const { decide, read } = setup({ entry: status });
      expect(await decide({ status: "approved" })).toEqual({ entryStatus: status, ok: true, paymentId: "pay-1" });
      expect(read().entry).toBe(status);
      expect(read().payment.status).toBe("approved");
      expect(read().audit[0]).toMatchObject({ after_data: { registration_status: status } });
    }
  });

  it("follows the entry as it is now, not as it was read", async () => {
    // Read as "waiting for its check"; in the meantime somebody approved the entrant.
    const { db, decide, read } = setup({ entry: "pending_review" });
    const pending = decide({ status: "approved" });
    db.rows("event_registrations")[0].status = "payment_review";
    expect(await pending).toMatchObject({ entryStatus: "paid", ok: true });
    expect(read().entry).toBe("paid");
  });

  it("wants a written reason before approving without a slip", async () => {
    const { decide, read } = setup({ payment: { slip_file_id: null } });
    expect(await decide({ status: "approved" })).toEqual({ ok: false, problem: "approve-needs-reason" });
    expect(read().payment.status).toBe("review");
    expect(await decide({ note: "รับเงินสดหน้างาน", status: "approved" })).toMatchObject({ ok: true });
    expect(read().audit[0]).toMatchObject({ metadata: { approved_without_slip: true } });
  });

  it("only the first of two people deciding at the same time counts", async () => {
    const { decide, read } = setup();
    const results = await Promise.all([decide({ status: "approved" }), decide({ reason: "ยอดไม่ตรง", status: "rejected" })]);
    expect(results).toContainEqual({ ok: false, problem: "payment-taken" });
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(read().audit).toHaveLength(1);
    expect(read().notices).toHaveLength(1);
  });

  it("keeps the reason for the payer apart from the staff note", async () => {
    const { decide, read } = setup();
    await decide({ note: "โทรถามแล้ว", reason: "ยอดเงินไม่ตรง", status: "rejected" });
    const { entry, notices, payment } = read();
    expect(entry).toBe("pending_payment");
    expect(payment.note).toBe("โทรถามแล้ว");
    expect(payment.verification).toMatchObject({ expected_amount: 1200, rejection: { reason: "ยอดเงินไม่ตรง" } });
    expect(String(notices[0].body)).toContain("ยอดเงินไม่ตรง");
    expect(String(notices[0].body)).not.toContain("โทรถามแล้ว");
  });

  it("does not ask for a new slip when the entry was cancelled", async () => {
    const { decide, read } = setup({ entry: "cancelled" });
    await decide({ reason: "ไม่พบเงินเข้า", status: "rejected" });
    expect(String(read().notices[0].body)).not.toContain("ส่งสลิปใหม่");
  });

  it("opens the page of the entry from every notice, where a new slip can be sent", async () => {
    for (const decision of [{ reason: "ยอดเงินไม่ตรง", status: "rejected" }, { status: "approved" }] as const) {
      const { decide, read } = setup();
      await decide(decision);
      expect(read().notices[0]).toMatchObject({ metadata: { link: "/member/events/reg-1#payment" } });
    }
  });

  it("keeps the links of an entry made with one press: the receipt, or the list on the member home", async () => {
    for (const [decision, link] of [[{ reason: "ยอดเงินไม่ตรง", status: "rejected" }, "/member#todo"], [{ status: "approved" }, "/receipts/pay-1"]] as const) {
      const { decide, read } = setup({ form: false });
      await decide(decision);
      expect(read().notices[0]).toMatchObject({ metadata: { link } });
    }
  });

  it("records a refund with its day and leaves the entry alone", async () => {
    const { decide, read } = setup({ entry: "cancelled", payment: { status: "approved" } });
    expect(await decide({ note: "โอนคืนแล้ว", refundedOn: "2026-12-29", status: "refunded" })).toMatchObject({ entryStatus: "cancelled", ok: true });
    expect(read().payment).toMatchObject({ status: "refunded", verification: { refund: { refunded_on: "2026-12-29" } } });
    expect(read().audit[0]).toMatchObject({ after_data: { refunded_on: "2026-12-29", status: "refunded" } });
  });

  it("frees the bank statement line when an approval is taken back, but not when the money was given back", async () => {
    for (const [status, line] of [["review", null], ["rejected", null], ["refunded", "pay-1"]] as const) {
      const { db, decide } = setup({ entry: "paid", payment: { status: "approved" } });
      db.rows("bank_statement_lines").push({ club_id: clubId, id: "line-1", matched_payment_id: "pay-1" });
      await decide({ status });
      expect(db.rows("bank_statement_lines")[0].matched_payment_id, status).toBe(line);
    }
  });

  it("says so when the same bank transaction already belongs to another payment", async () => {
    const { db, decide } = setup({ payment: { status: "rejected" } });
    db.rows("payment_records").push({ club_id: clubId, id: "pay-2", slip_transaction_ref: "REF0001", status: "approved" });
    expect(await decide({ status: "approved" })).toEqual({ ok: false, problem: "slip-duplicate-approved" });
  });

  it("puts no payer name or bank reference into the audit log", async () => {
    const { decide, read } = setup({ payment: { payer_name: "ผู้โอน ทดสอบ", verification: { qr: { payload: "0041TEST", reference: "REF0001", state: "read" } } } });
    await decide({ status: "approved" });
    const text = JSON.stringify(read().audit);
    for (const secret of ["ผู้โอน", "REF0001", "0041TEST"]) expect(text).not.toContain(secret);
  });
});

describe("decideEntryPayment", () => {
  it("approves the slip in review; an entry that still waits for its check stays there", async () => {
    const { read, staff } = setup({ entry: "pending_review" });
    expect(await decideEntryPayment(staff, { decision: "approve", registrationId: "reg-1" })).toEqual({ ok: true });
    expect(read()).toMatchObject({ entry: "pending_review", payment: { status: "approved" } });
  });

  it("does not approve an amount that is not the fee, but can refuse it", async () => {
    const { read, staff } = setup({ payment: { amount: 1000 } });
    const result = await decideEntryPayment(staff, { decision: "approve", registrationId: "reg-1" });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.message).toContain("ตรวจสลิป");
    expect(read().payment.status).toBe("review");
    expect(await decideEntryPayment(staff, { decision: "reject", note: "ยอดเงินไม่ตรง", registrationId: "reg-1" })).toEqual({ ok: true });
    expect(read().payment).toMatchObject({ note: "ยอดเงินไม่ตรง", status: "rejected", verification: { rejection: { reason: "ยอดเงินไม่ตรง" } } });
  });

  it("says so when there is no slip to decide about", async () => {
    const { staff } = setup({ payment: { status: "approved" } });
    expect(await decideEntryPayment(staff, { decision: "approve", registrationId: "reg-1" })).toMatchObject({ message: expect.stringContaining("ไม่มีสลิปรอตรวจ"), ok: false });
  });

  it("does not see payments of another club", async () => {
    const { staff } = setup();
    expect(await decideEntryPayment({ ...staff, clubId: "club-2" }, { decision: "approve", registrationId: "reg-1" })).toMatchObject({ ok: false });
  });
});
