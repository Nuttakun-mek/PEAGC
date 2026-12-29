import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SlipQrRead } from "./slip-qr-reader";
import { type TestRow, testDb } from "./test-db";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ admin: null as unknown, qr: { kind: "not-found" } as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake.admin }));
// Reading real pictures is tested in slip-qr-reader.test.ts.
vi.mock("./slip-qr-reader", () => ({ readSlipQr: async () => fake.qr }));

const { storePaymentSlip } = await import("./slip-upload");

const clubId = "club-1";
const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0));
/** A different picture for every number, so the files differ and the QR decides. */
const picture = (n: number) => new File([new Uint8Array([0x89, ...text("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...text("IHDR"), 0, 0, 0, 2, 0, 0, 0, 3, n])], "slip.png", { type: "image/png" });
const slipQr = (reference: string): SlipQrRead => ({ bankCode: "004", bankName: "ธนาคารกสิกรไทย", kind: "slip", payload: `payload-${reference}`, reference });

function setup(payments: TestRow[] = []) {
  const db = testDb(
    { club_payment_settings: [], files: [], payment_records: payments.map((payment) => ({ club_id: clubId, ...payment })) },
    {
      beforeWrite(table, row, others) {
        if (table !== "payment_records" || !row.slip_transaction_ref || row.status === "rejected") return;
        if (others.some((other) => other.slip_transaction_ref === row.slip_transaction_ref && other.status !== "rejected")) return { code: "23505", message: "duplicate key value" };
      },
    },
  );
  fake.admin = db.client;
  return db;
}

const base = { amount: 1200, clubId, eventRegistrationId: "reg-1", memberId: null, purpose: "event" as const, userId: null };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fake.qr = { kind: "not-found" };
});

describe("storePaymentSlip", () => {
  it("takes a slip from somebody without an account, with the name on the paying account", async () => {
    const db = setup();
    fake.qr = slipQr("REF0001");
    const result = await storePaymentSlip({ ...base, file: picture(1), payerName: "ผู้โอน ทดสอบ", transferredAt: "2026-12-30T02:45:00.000Z" });
    expect(result).toMatchObject({ ok: true, status: "review", warnings: [] });
    expect(db.rows("payment_records")[0]).toMatchObject({
      created_by: null,
      member_id: null,
      payer_name: "ผู้โอน ทดสอบ",
      slip_transaction_ref: "REF0001",
      status: "review",
      transferred_at: "2026-12-30T02:45:00.000Z",
      verification: { expected_amount: 1200, qr: { bank_code: "004", payload: "payload-REF0001", reference: "REF0001", state: "read" } },
    });
    expect(db.objects.size).toBe(1);
  });

  it("keeps no payer name inside the check details", async () => {
    const db = setup();
    await storePaymentSlip({ ...base, file: picture(1), payerName: "ผู้โอน ทดสอบ" });
    expect(JSON.stringify(db.rows("payment_records")[0].verification)).not.toContain("ผู้โอน");
  });

  it("a QR that cannot be read is no problem for the payer", async () => {
    const db = setup();
    for (const [n, qr, state] of [
      [1, { kind: "not-found" }, "not-found"],
      [2, { kind: "payment" }, "payment"],
      [3, { kind: "skipped", reason: "error" }, "error"],
    ] as const) {
      fake.qr = qr;
      expect(await storePaymentSlip({ ...base, eventRegistrationId: `reg-${n}`, file: picture(n) })).toMatchObject({ ok: true, status: "review" });
      expect(db.rows("payment_records").at(-1)).toMatchObject({ slip_transaction_ref: null, verification: { qr: { state } } });
    }
  });

  it("refuses the same bank transaction in another picture, before storing anything", async () => {
    const db = setup([{ id: "pay-1", slip_sha256: "other", slip_transaction_ref: "REF0001", status: "review" }]);
    fake.qr = slipQr("REF0001");
    const result = await storePaymentSlip({ ...base, file: picture(2) });
    expect(result).toEqual({ error: "duplicate-slip", message: "สลิปนี้เคยใช้ชำระรายการอื่นแล้ว ใช้สลิปของการโอนครั้งนี้", ok: false });
    expect(db.writes).toEqual([]);
    expect(db.objects.size).toBe(0);
  });

  it("lets a transfer be used again when its earlier payment was refused", async () => {
    setup([{ id: "pay-1", slip_sha256: "other", slip_transaction_ref: "REF0001", status: "rejected" }]);
    fake.qr = slipQr("REF0001");
    expect(await storePaymentSlip({ ...base, file: picture(2) })).toMatchObject({ ok: true });
  });

  it("two people sending the same transfer at the same moment: one gets through, nothing is left behind", async () => {
    const db = setup();
    fake.qr = slipQr("REF0001");
    const results = await Promise.all([1, 2].map((n) => storePaymentSlip({ ...base, eventRegistrationId: `reg-${n}`, file: picture(n) })));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ error: "duplicate-slip" });
    expect(db.rows("payment_records")).toHaveLength(1);
    expect(db.rows("files")).toHaveLength(1);
    expect(db.objects.size).toBe(1);
  });

  it("a new slip after a refusal replaces the old one on the same payment and keeps its history", async () => {
    const db = setup([{ id: "pay-1", slip_file_id: "file-old", slip_transaction_ref: "REF0001", status: "rejected", verification: { rejection: { at: "2026-12-30T03:00:00Z", reason: "ยอดเงินไม่ตรง" } } }]);
    fake.qr = slipQr("REF0002");
    expect(await storePaymentSlip({ ...base, existingPaymentId: "pay-1", file: picture(2) })).toMatchObject({ ok: true, paymentId: "pay-1" });
    const [payment] = db.rows("payment_records");
    expect(payment).toMatchObject({ slip_transaction_ref: "REF0002", status: "review", verification: { history: [{ file_id: "file-old", reason: "ยอดเงินไม่ตรง" }] } });
    expect(payment.verification).not.toHaveProperty("rejection");
  });

  it("never touches a payment that was approved in the meantime", async () => {
    const db = setup([{ id: "pay-1", status: "approved" }]);
    expect(await storePaymentSlip({ ...base, existingPaymentId: "pay-1", file: picture(1) })).toMatchObject({ message: "รายการนี้ชำระเรียบร้อยแล้ว", ok: false });
    expect(db.rows("payment_records")[0].status).toBe("approved");
  });

  it("does not take an upload ticket from somebody who is not signed in", async () => {
    const db = setup();
    expect(await storePaymentSlip({ ...base, file: { directTicket: "v1.something.else" } })).toMatchObject({ error: "upload-failed", ok: false });
    expect(db.writes).toEqual([]);
  });

  it("member forms, which do not ask for a payer name, do not write that column", async () => {
    const db = setup();
    await storePaymentSlip({ ...base, file: picture(1), memberId: "member-1", userId: "user-1" });
    expect(db.rows("payment_records")[0]).toMatchObject({ member_id: "member-1" });
    expect(db.rows("payment_records")[0]).not.toHaveProperty("payer_name");
  });

  it("refuses files that are no picture or PDF", async () => {
    setup();
    expect(await storePaymentSlip({ ...base, file: new File(["hello"], "slip.txt") })).toMatchObject({ error: "invalid-file", ok: false });
  });
});
