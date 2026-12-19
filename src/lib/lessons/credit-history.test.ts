import { describe, expect, it } from "vitest";

import { canCancelPackageOrder, creditHistoryByEnrollment, creditHistoryText, toCreditHistoryRow } from "./credit-history";

describe("credit history", () => {
  it("labels each ledger row in Thai with the round or the staff note", () => {
    expect(creditHistoryText({ note: "แพ็กเกจ 8 ครั้ง", reason: "purchase", slot: null })).toEqual({ detail: null, label: "ซื้อแพ็กเกจ" });
    expect(creditHistoryText({ note: null, reason: "booking", slot: { lesson_date: "2026-12-01", start_time: "16:30:00", title: "กอล์ฟพื้นฐาน" } })).toEqual({
      detail: "กอล์ฟพื้นฐาน อ. 1 ธ.ค. 69 16:30 น.",
      label: "จองรอบเรียน",
    });
    expect(creditHistoryText({ note: "ชดเชยฝนตก", reason: "adjust", slot: null })).toEqual({ detail: "ชดเชยฝนตก", label: "ผู้ดูแลปรับเครดิต" });
    expect(creditHistoryText({ note: null, reason: "expired", slot: null })).toEqual({ detail: null, label: "เครดิตหมดอายุ" });
  });

  it("groups by package, newest first, with the balance after each row", () => {
    const rows = [
      { booking_id: null, created_at: "2026-11-01T03:00:00Z", delta: 8, enrollment_id: "e1", id: "t1", note: "8 ครั้ง", reason: "purchase" as const, slot: null },
      { booking_id: "b1", created_at: "2026-11-05T03:00:00Z", delta: -1, enrollment_id: "e1", id: "t2", note: null, reason: "booking" as const, slot: null },
      { booking_id: "b1", created_at: "2026-11-06T03:00:00Z", delta: 1, enrollment_id: "e1", id: "t3", note: null, reason: "refund" as const, slot: null },
      { booking_id: "b2", created_at: "2026-11-07T03:00:00Z", delta: -1, enrollment_id: "e1", id: "t4", note: null, reason: "booking" as const, slot: null },
      { booking_id: null, created_at: "2026-11-02T03:00:00Z", delta: 1, enrollment_id: "e2", id: "t5", note: "ทดลอง", reason: "purchase" as const, slot: null },
    ];
    const grouped = creditHistoryByEnrollment(rows);
    expect(grouped.get("e1")?.map((row) => [row.id, row.balanceAfter])).toEqual([
      ["t4", 7],
      ["t3", 8],
      ["t2", 7],
      ["t1", 8],
    ]);
    expect(grouped.get("e2")?.[0]).toMatchObject({ balanceAfter: 1, label: "ซื้อแพ็กเกจ" });
  });

  it("reads the embedded booking round", () => {
    const row = toCreditHistoryRow({
      booking_id: "b1",
      created_at: "2026-11-05T03:00:00Z",
      delta: -1,
      enrollment_id: "e1",
      id: "t2",
      lesson_bookings: [{ lesson_slots: { lesson_date: "2026-12-01", start_time: "16:30:00", title: "กอล์ฟพื้นฐาน" } }],
      note: null,
      reason: "booking",
    });
    expect(row.slot).toEqual({ lesson_date: "2026-12-01", start_time: "16:30:00", title: "กอล์ฟพื้นฐาน" });
    expect(toCreditHistoryRow({ booking_id: null, created_at: "x", delta: 2, enrollment_id: "e", id: "t", lesson_bookings: null, note: null, reason: "adjust" }).slot).toBeNull();
  });
});

describe("cancel a package order", () => {
  it("only while unpaid and without a slip", () => {
    expect(canCancelPackageOrder("pending_payment", null)).toBe(true);
    expect(canCancelPackageOrder("pending_payment", { hasSlip: false, status: "pending" })).toBe(true);
    expect(canCancelPackageOrder("pending_payment", { hasSlip: true, status: "pending" })).toBe(false);
    expect(canCancelPackageOrder("pending_payment", { hasSlip: true, status: "review" })).toBe(false);
    expect(canCancelPackageOrder("pending_payment", { hasSlip: true, status: "rejected" })).toBe(false);
    expect(canCancelPackageOrder("active", null)).toBe(false);
  });
});
