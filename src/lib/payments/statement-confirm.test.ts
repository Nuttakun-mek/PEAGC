import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DecidableEntry, DecidablePayment } from "./decision";
import { type TestRow, testDb } from "./test-db";

vi.mock("server-only", () => ({}));
const admin = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin.client }));

const { confirmPair, undoPair } = await import("./statement-confirm");

function setup({ entry = "payment_review", line = {}, payment = {} }: { entry?: string; line?: TestRow; payment?: TestRow } = {}) {
  const registration: TestRow = { club_id: "club-1", event_entries: null, events: { name: "คัดตัวทดสอบ" }, id: "reg-1", member_id: "member-1", status: entry };
  const slip: TestRow = {
    amount: 1500,
    club_id: "club-1",
    description: null,
    event_registrations: registration,
    id: "pay-1",
    member_id: "member-1",
    note: null,
    purpose: "event",
    receipt_no: null,
    reviewed_at: null,
    slip_file_id: "file-1",
    status: "review",
    transferred_at: "2026-12-30T03:15:00Z",
    verification: {},
    ...payment,
  };
  const db = testDb({
    audit_logs: [],
    bank_statement_lines: [{ amount: 1500, club_id: "club-1", id: "line-1", matched_at: null, matched_payment_id: null, payment_records: slip, ...line }],
    event_registrations: [registration],
    member_notifications: [],
    payment_records: [slip],
  });
  admin.client = db.client;
  const staff = { clubId: "club-1", supabase: db.client, userId: "treasurer-1" };
  const confirm = () =>
    confirmPair(staff, {
      entry: { ...registration } as unknown as DecidableEntry,
      lineId: "line-1",
      payment: { ...slip } as unknown as DecidablePayment,
    });
  return { confirm, db, line: () => db.rows("bank_statement_lines")[0], registration, slip, staff };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("confirmPair", () => {
  it("claims the line, accepts the slip and marks the entry paid", async () => {
    const { confirm, db, line, registration, slip } = setup();
    expect(await confirm()).toBeNull();
    expect(line()).toMatchObject({ matched_by: "treasurer-1", matched_payment_id: "pay-1" });
    expect(slip.status).toBe("approved");
    expect(registration.status).toBe("paid");
    expect(db.rows("audit_logs")[0]).toMatchObject({ action: "payment.reviewed", metadata: { source: "admin.bank_statement" } });
  });

  it("keeps an entry that still waits for its check where it is", async () => {
    const { confirm, registration, slip } = setup({ entry: "pending_review" });
    expect(await confirm()).toBeNull();
    expect(slip.status).toBe("approved");
    expect(registration.status).toBe("pending_review");
  });

  it("does not use a transfer that belongs to another payment, or another amount", async () => {
    for (const line of [{ matched_payment_id: "pay-9" }, { amount: 1000 }, { club_id: "club-2" }]) {
      const { confirm, slip } = setup({ line });
      expect(await confirm()).toBe("line-taken");
      expect(slip.status).toBe("review");
    }
  });

  it("counts one of two people confirming at the same time", async () => {
    const { confirm, db } = setup();
    expect((await Promise.all([confirm(), confirm()])).sort()).toEqual([null, "line-taken"].sort());
    expect(db.rows("member_notifications")).toHaveLength(1);
  });

  it("gives the line back when the slip was decided by somebody else in the meantime", async () => {
    const { confirm, line, slip } = setup();
    const pending = confirm();
    slip.status = "rejected";
    expect(await pending).toBe("payment-taken");
    expect(line().matched_payment_id).toBeNull();
  });

  it("only adds the line to a payment that was accepted before", async () => {
    const { confirm, db, line } = setup({ entry: "paid", payment: { reviewed_at: "2026-12-01T04:00:00Z", status: "approved" } });
    expect(await confirm()).toBeNull();
    expect(line().matched_payment_id).toBe("pay-1");
    expect(db.rows("audit_logs")).toHaveLength(0);
    expect(db.rows("member_notifications")).toHaveLength(0);
  });
});

describe("undoPair", () => {
  it("puts a slip that was accepted through the pair back in the list", async () => {
    const { confirm, line, registration, slip, staff } = setup();
    await confirm();
    expect(await undoPair(staff, "line-1")).toBeNull();
    expect(line().matched_payment_id).toBeNull();
    expect(slip.status).toBe("review");
    expect(registration.status).toBe("payment_review");
  });

  it("leaves a payment that a person had accepted before as it is", async () => {
    const { confirm, line, registration, slip, staff } = setup({ entry: "paid", payment: { reviewed_at: "2026-12-01T04:00:00Z", status: "approved" } });
    await confirm();
    expect(await undoPair(staff, "line-1")).toBeNull();
    expect(line().matched_payment_id).toBeNull();
    expect(slip.status).toBe("approved");
    expect(registration.status).toBe("paid");
  });

  it("does nothing for a line without a payment", async () => {
    const { staff } = setup({ line: { payment_records: null } });
    expect(await undoPair(staff, "line-1")).toBe("line-taken");
    expect(await undoPair({ ...staff, clubId: "club-2" }, "line-1")).toBe("line-taken");
  });
});
