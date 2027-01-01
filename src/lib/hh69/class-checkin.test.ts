import { describe, expect, it } from "vitest";

import { CLASS_TOKEN, HH69_QR_LATE_MINUTES, classCheckInPath, classCheckInView, classQrOpen } from "./class-checkin";

describe("classQrOpen", () => {
  const item = { ends_at: "2026-12-22T11:00:00Z", starts_at: "2026-12-22T10:00:00Z", status: "scheduled" };
  it("opens the check-in minutes before the start and closes at the end", () => {
    expect(classQrOpen(item, Date.parse("2026-12-22T09:29:59Z"), 30)).toBe(false);
    expect(classQrOpen(item, Date.parse("2026-12-22T09:30:00Z"), 30)).toBe(true);
    expect(classQrOpen(item, Date.parse("2026-12-22T11:00:00Z"), 30)).toBe(true);
    expect(classQrOpen(item, Date.parse("2026-12-22T11:00:01Z"), 30)).toBe(false);
  });
  it("follows the project's own minutes, and never for a cancelled class", () => {
    expect(classQrOpen(item, Date.parse("2026-12-22T09:00:00Z"), 60)).toBe(true);
    expect(classQrOpen({ ...item, status: "cancelled" }, Date.parse("2026-12-22T10:10:00Z"), 30)).toBe(false);
  });
});

describe("classCheckInView", () => {
  const times = { ends_at: "2026-12-22T11:00:00Z", starts_at: "2026-12-22T10:00:00Z" };
  it("says the seat is marked", () => {
    expect(classCheckInView({ result: "attended" })).toMatchObject({ kind: "success", title: "เช็กชื่อสำเร็จ" });
    expect(classCheckInView({ result: "late" }).body).toContain(`${HH69_QR_LATE_MINUTES} นาที`);
    expect(classCheckInView({ result: "already", status: "attended" })).toMatchObject({ kind: "success", title: "เช็กชื่อไว้แล้ว" });
  });
  it("asks for the instructor when marked absent, not in the class or not linked", () => {
    expect(classCheckInView({ result: "already", status: "absent" })).toMatchObject({ kind: "error" });
    expect(classCheckInView({ result: "not-in-class" }).body).toContain("บอกผู้สอน");
    expect(classCheckInView({ result: "not-linked" }).body).toContain("บอกผู้สอน");
  });
  it("gives the times of too early and of the other class (Bangkok clock)", () => {
    const early = classCheckInView({ ...times, opens_at: "2026-12-22T09:30:00Z", result: "too-early" });
    expect(early).toMatchObject({ kind: "error", tryAgain: true });
    expect(early.body).toContain("16:30 น.");
    expect(early.body).toContain("17:00 น.");
    expect(classCheckInView({ ...times, other_starts_at: "2026-12-22T12:00:00Z", result: "other-class" }).body).toContain("19:00 น.");
  });
  it("has words for the rest", () => {
    for (const result of ["ended", "cancelled", "invalid", "failed"]) expect(classCheckInView({ result })).toMatchObject({ kind: "error" });
  });
});

describe("class QR address", () => {
  it("points to the member check-in page", () => {
    expect(classCheckInPath("0123456789abcdef0123456789abcdef")).toBe("/member/check-in?class=0123456789abcdef0123456789abcdef");
    expect(CLASS_TOKEN.test("0123456789abcdef0123456789abcdef")).toBe(true);
    expect(CLASS_TOKEN.test("nope")).toBe(false);
  });
});
