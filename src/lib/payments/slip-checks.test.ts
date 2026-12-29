import { describe, expect, it } from "vitest";

import { slipChecks, slipHeadline } from "./slip-checks";
import type { MatchLine } from "./statement-match";

const line: MatchLine = { amount: 1500, bookedAt: "2026-12-30T03:15:00Z", counterparty: null, description: null, hasTime: true, id: "l1", reference: null };
const qr = { bank_code: "004", bank_name: "ธนาคารกสิกรไทย", checked_at: "", payload: "x", reference: "REF0001", state: "read" };
const check = (input: Partial<Parameters<typeof slipChecks>[0]>) => slipChecks({ line: null, match: undefined, reference: null, verification: null, ...input });
const oks = (checks: ReturnType<typeof slipChecks>) => checks.map((item) => item.ok);

describe("slipChecks", () => {
  it("passes all three when the QR was read, the reference is new and the money was found", () => {
    const checks = check({ match: { line, reasons: ["time"], state: "sure" }, reference: "REF0001", verification: { qr } });
    expect(oks(checks)).toEqual([true, true, true]);
    expect(checks[0].detail).toBe("ธนาคารกสิกรไทย · เลขอ้างอิง REF0001");
    expect(checks[2].detail).toContain("1,500 บาท");
    expect(slipHeadline(checks)).toEqual({ label: "พบเงินเข้าแล้ว", tone: "success" });
  });

  it("says what cannot be told without calling it wrong", () => {
    for (const state of ["not-found", "pdf", "error", "other"]) expect(oks(check({ verification: { qr: { checked_at: "", state } } })), state).toEqual([null, null, null]);
    const old = check({ verification: null });
    expect(oks(old)).toEqual([null, null, null]);
    expect(slipHeadline(old)).toBeNull();
  });

  it("puts what is wrong first", () => {
    expect(slipHeadline(check({ verification: { qr: { checked_at: "", state: "payment" } } }))).toEqual({ label: "ไม่ใช่สลิป", tone: "warning" });
    const twice = check({ match: { line, reasons: ["time"], state: "sure" }, reference: "REF0001", verification: { duplicates: [{ payment_id: "p", reason: "same-file", status: "review" }], qr } });
    expect(oks(twice)).toEqual([true, false, true]);
    expect(slipHeadline(twice)?.label).toBe("สลิปอาจซ้ำ");
    expect(slipHeadline(check({ match: { state: "missing" } }))?.label).toBe("ไม่พบเงินเข้า");
  });

  it("tells a day that was not imported from money that did not come", () => {
    expect(check({ match: { state: "not-covered" } })[2]).toMatchObject({ ok: null });
    expect(check({ match: { state: "missing" } })[2]).toMatchObject({ ok: false });
    expect(check({ match: { lines: [line], state: "choose", tied: true } })[2]).toMatchObject({ ok: false });
  });

  it("shows the statement line of a payment that was already confirmed", () => {
    expect(check({ line, match: { state: "missing" } })[2]).toMatchObject({ detail: expect.stringContaining("10:15"), ok: true });
    expect(check({ line: { ...line, hasTime: false } })[2].detail).not.toContain(":");
  });

  it("adds the slip-checking service only when it answered", () => {
    const auto = { checked_at: "", provider: "slipok", reasons: [] as string[] };
    expect(check({ verification: { auto: { ...auto, state: "skipped" } } })).toHaveLength(3);
    expect(check({ verification: { auto: { ...auto, state: "passed" } } })[3]).toMatchObject({ ok: true });
    const failed = check({ verification: { auto: { ...auto, amount: 1000, reasons: ["ยอดไม่ตรง"], state: "failed" } } });
    expect(failed[3]).toMatchObject({ detail: "ยอดไม่ตรง · ยอด 1,000 บาท", ok: false });
  });
});
