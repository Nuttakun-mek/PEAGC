import { beforeEach, describe, expect, it, vi } from "vitest";

import { type TestRow, testDb } from "../payments/test-db";
import { bangkokToday } from "../membership/lifecycle";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ admin: null as unknown, reference: null as string | null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake.admin }));
vi.mock("../payments/slip-qr-reader", () => ({
  readSlipQr: async () => (fake.reference ? { bankCode: "014", bankName: "ธนาคารไทยพาณิชย์", kind: "slip", payload: "p", reference: fake.reference } : { kind: "not-found" }),
}));

const { checkEntrySlip, storeEntrySlip } = await import("./pay");

const event = { clubId: "club-1", fee: 1200, id: "event-1" };
const chars = (value: string) => Array.from(value, (char) => char.charCodeAt(0));
const picture = (n: number) => new File([new Uint8Array([0x89, ...chars("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...chars("IHDR"), 0, 0, 0, 2, 0, 0, 0, 3, n])], "slip.png", { type: "image/png" });

function form(changes: Record<string, File | string | null> = {}) {
  const data = new FormData();
  const values = { payerName: "ผู้โอน ทดสอบ", slip: picture(1), transferredDate: bangkokToday(), transferredTime: "00:00", ...changes };
  for (const [name, value] of Object.entries(values)) if (value !== null) data.set(name, value);
  return data;
}

function setup({ entry = "pending_payment", payments = [] }: { entry?: string; payments?: TestRow[] } = {}) {
  const registration: TestRow = { club_id: "club-1", created_at: "2026-12-30T01:00:00Z", event_id: "event-1", events: { name: "คัดตัวทดสอบ" }, id: "reg-1", member_id: null, status: entry };
  const rows = payments.map((payment) => ({ club_id: "club-1", created_at: "2026-12-30T01:05:00Z", ...payment }));
  registration.payment_records = rows.filter((row: TestRow) => row.event_registration_id === "reg-1");
  const db = testDb({ audit_logs: [], club_payment_settings: [], event_registrations: [registration], files: [], payment_records: rows });
  fake.admin = db.client;
  return db;
}

beforeEach(() => {
  fake.reference = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("checkEntrySlip", () => {
  it("lets a good slip through and writes nothing", async () => {
    const db = setup();
    fake.reference = "REF0001";
    const result = await checkEntrySlip(form(), event);
    expect(result).toMatchObject({ ok: true, slip: { event, payerName: "ผู้โอน ทดสอบ", slip: { qr: { reference: "REF0001" } } } });
    expect(db.writes).toEqual([]);
    expect(db.objects.size).toBe(0);
  });

  it("names the field that is wrong", async () => {
    setup();
    expect(await checkEntrySlip(form({ slip: null }), event)).toMatchObject({ field: "slip", ok: false });
    expect(await checkEntrySlip(form({ slip: new File([], "") }), event)).toMatchObject({ field: "slip", ok: false });
    expect(await checkEntrySlip(form({ payerName: "  " }), event)).toMatchObject({ field: "payerName", ok: false });
    expect(await checkEntrySlip(form({ transferredDate: "2999-01-01" }), event)).toMatchObject({ field: "transferredDate", ok: false });
    expect(await checkEntrySlip(form({ transferredTime: "" }), event)).toMatchObject({ field: "transferredTime", ok: false });
    expect(await checkEntrySlip(form({ slip: new File(["no picture"], "slip.png", { type: "image/png" }) }), event)).toMatchObject({ field: "slip", ok: false });
  });

  it("refuses a transfer another payment already used", async () => {
    setup({ payments: [{ event_registrations: { event_id: "event-9" }, id: "pay-1", slip_transaction_ref: "REF0001", status: "approved" }] });
    fake.reference = "REF0001";
    expect(await checkEntrySlip(form(), event)).toEqual({ field: "slip", message: "สลิปนี้เคยใช้ชำระรายการอื่นแล้ว ใช้สลิปของการโอนครั้งนี้", ok: false });
  });

  it("tells somebody who sends the same entry twice that they have entered already", async () => {
    setup({ payments: [{ event_registrations: { event_id: "event-1" }, id: "pay-1", slip_transaction_ref: "REF0001", status: "review" }] });
    fake.reference = "REF0001";
    const result = await checkEntrySlip(form(), event);
    expect(result).toMatchObject({ field: "slip", ok: false });
    if (!result.ok) expect(result.message).toContain("ไม่ต้องสมัครซ้ำ");
  });

  it("refuses the same picture on a waiting payment even when its QR cannot be read", async () => {
    const db = setup();
    const first = await checkEntrySlip(form(), event);
    if (!first.ok) throw new Error("the first slip has to pass");
    await storeEntrySlip(first.slip, { registrationId: "reg-1" });
    db.rows("payment_records")[0].event_registrations = { event_id: "event-1" };
    expect(await checkEntrySlip(form(), event)).toMatchObject({ field: "slip", ok: false });
    // The same payment may send its own picture again.
    expect(await checkEntrySlip(form(), event, { currentPaymentId: db.rows("payment_records")[0].id as string })).toMatchObject({ ok: true });
  });

  it("does not ask for money when there is no fee", async () => {
    setup();
    expect(await checkEntrySlip(form(), { ...event, fee: 0 })).toMatchObject({ field: "slip", ok: false });
  });
});

describe("storeEntrySlip", () => {
  async function send(options: Parameters<typeof setup>[0]) {
    const db = setup(options);
    const checked = await checkEntrySlip(form(), event);
    if (!checked.ok) throw new Error(checked.message);
    return { db, result: await storeEntrySlip(checked.slip, { registrationId: "reg-1" }) };
  }

  it("stores the slip and moves an entry that waits for its payment", async () => {
    const { db, result } = await send({ entry: "pending_payment" });
    expect(result).toEqual({ ok: true });
    expect(db.rows("payment_records")[0]).toMatchObject({ amount: 1200, event_registration_id: "reg-1", payer_name: "ผู้โอน ทดสอบ", status: "review" });
    expect(db.rows("event_registrations")[0].status).toBe("payment_review");
    expect(db.rows("audit_logs")[0]).toMatchObject({ action: "payment.proof_uploaded", actor_user_id: null, after_data: { registration_status: "payment_review", status: "review" } });
    expect(JSON.stringify(db.rows("audit_logs"))).not.toContain("ผู้โอน");
  });

  it("leaves an entry that waits for its check, or stands in the queue, where it is", async () => {
    for (const entry of ["pending_review", "waitlist"]) {
      const { db, result } = await send({ entry });
      expect(result).toEqual({ ok: true });
      expect(db.rows("payment_records")[0].status).toBe("review");
      expect(db.rows("event_registrations")[0].status).toBe(entry);
    }
  });

  it("puts a new slip on the refused payment instead of adding a second one", async () => {
    const { db } = await send({ payments: [{ event_registration_id: "reg-1", id: "pay-1", status: "rejected" }] });
    expect(db.rows("payment_records")).toHaveLength(1);
    expect(db.rows("payment_records")[0]).toMatchObject({ id: "pay-1", status: "review" });
  });

  it("asks for nothing more once the money was accepted", async () => {
    const { db, result } = await send({ entry: "paid", payments: [{ event_registration_id: "reg-1", id: "pay-1", status: "approved" }] });
    expect(result).toMatchObject({ ok: false });
    expect(db.rows("payment_records")).toHaveLength(1);
  });

  it("never throws: an unknown entry is an answer, not a crash", async () => {
    setup();
    const checked = await checkEntrySlip(form(), event);
    if (!checked.ok) throw new Error(checked.message);
    expect(await storeEntrySlip(checked.slip, { registrationId: "somebody-else" })).toMatchObject({ ok: false });
    fake.admin = null;
    expect(await storeEntrySlip(checked.slip, { registrationId: "reg-1" })).toMatchObject({ ok: false });
  });
});
