import { describe, expect, it } from "vitest";

import { cleanPayerName, entrySlipErrors, entrySlipTransferredAt, firstEntrySlipError } from "./pay-fields";

// 30 Dec 2026, 10:00 in Bangkok.
const now = new Date("2026-12-30T03:00:00Z");
const good = { hasFile: true, payerName: "สมมติ ทดสอบ", transferredDate: "2026-12-30", transferredTime: "09:45" };

describe("entrySlipErrors", () => {
  it("accepts a complete set of fields", () => {
    expect(entrySlipErrors(good, now)).toEqual({});
  });

  it("names every missing field, in words that say what to do", () => {
    const errors = entrySlipErrors({ hasFile: false, payerName: " ", transferredDate: "", transferredTime: "" }, now);
    expect(Object.keys(errors).sort()).toEqual(["payerName", "slip", "transferredDate", "transferredTime"]);
    expect(errors.slip).toContain("แนบสลิป");
  });

  it("refuses an account number in place of a name", () => {
    expect(entrySlipErrors({ ...good, payerName: "123-4-56789-0" }, now).payerName).toContain("ไม่ใช่เลขที่บัญชี");
    expect(entrySlipErrors({ ...good, payerName: "Somsri T." }, now)).toEqual({});
  });

  it("refuses a name that is too long for the column", () => {
    expect(entrySlipErrors({ ...good, payerName: "ก".repeat(161) }, now).payerName).toContain("160");
    expect(entrySlipErrors({ ...good, payerName: "ก".repeat(160) }, now)).toEqual({});
  });

  it("refuses a transfer that has not happened yet", () => {
    expect(entrySlipErrors({ ...good, transferredDate: "2026-12-31" }, now).transferredDate).toContain("ยังมาไม่ถึง");
    expect(entrySlipErrors({ ...good, transferredTime: "10:30" }, now).transferredTime).toContain("ยังมาไม่ถึง");
  });

  it("allows a clock that runs a few minutes ahead, and any time on an earlier day", () => {
    expect(entrySlipErrors({ ...good, transferredTime: "10:05" }, now)).toEqual({});
    expect(entrySlipErrors({ ...good, transferredDate: "2026-12-29", transferredTime: "23:50" }, now)).toEqual({});
  });

  it("uses the Bangkok day, not the UTC day", () => {
    // 00:30 on the 31st in Bangkok is still the 30th in UTC.
    const night = new Date("2026-12-30T17:30:00Z");
    expect(entrySlipErrors({ ...good, transferredDate: "2026-12-31", transferredTime: "00:20" }, night)).toEqual({});
  });

  it("refuses very old and impossible dates", () => {
    expect(entrySlipErrors({ ...good, transferredDate: "2026-01-15" }, now).transferredDate).toContain("6 เดือน");
    expect(entrySlipErrors({ ...good, transferredDate: "2026-02-31" }, now).transferredDate).toContain("ไม่ถูกต้อง");
    expect(entrySlipErrors({ ...good, transferredTime: "25:10" }, now).transferredTime).toContain("ไม่ถูกต้อง");
  });
});

describe("entrySlipTransferredAt", () => {
  it("reads the typed date and time as Bangkok time", () => {
    expect(entrySlipTransferredAt("2026-12-30", "09:45")).toBe("2026-12-30T02:45:00.000Z");
    expect(entrySlipTransferredAt("2026-12-30", "00:10")).toBe("2026-12-29T17:10:00.000Z");
  });

  it("gives null instead of a wrong moment", () => {
    for (const [date, time] of [["", "09:00"], ["2026-12-30", ""], ["2026-13-01", "09:00"], ["2026-02-30", "09:00"], ["30/12/2026", "09:00"], ["2026-12-30", "9:00"]]) {
      expect(entrySlipTransferredAt(date, time)).toBeNull();
    }
  });
});

describe("small helpers", () => {
  it("finds the first wrong field in page order", () => {
    expect(firstEntrySlipError({ payerName: "ข", transferredTime: "ค" })).toEqual({ field: "payerName", message: "ข" });
    expect(firstEntrySlipError({})).toBeNull();
  });

  it("tidies a typed name", () => {
    expect(cleanPayerName("  นาย  สมมติ\n ทดสอบ ")).toBe("นาย สมมติ ทดสอบ");
  });
});
