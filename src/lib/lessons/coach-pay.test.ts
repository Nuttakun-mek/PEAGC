import { describe, expect, it } from "vitest";

import { type CoachPayItem, coachPayCsvRows, coachPayRows, coachPayTotals, parseHourlyRate, payMonth, payMonthOptions, teachingPay } from "./coach-pay";
import { monthlyTeaching } from "./coach-view";

const item = (coach_id: string, lesson_date: string, start_time: string, end_time: string, status = "open", kind: CoachPayItem["kind"] = "round"): CoachPayItem => ({
  coach_id, end_time, item_id: `${coach_id}-${lesson_date}-${start_time}`, kind, lesson_date, start_time, status,
});

describe("coachPayRows", () => {
  const now = Date.parse("2026-12-20T12:00:00+07:00");
  const items = [
    item("c1", "2026-12-05", "17:00:00", "18:30:00"),
    item("c1", "2026-12-10", "09:00:00", "10:00:00", "open", "class"),
    item("c1", "2026-12-12", "09:00:00", "10:00:00", "cancelled"),
    item("c1", "2026-12-15", "09:00:00", "10:00:00", "draft"),
    item("c1", "2026-12-28", "09:00:00", "11:00:00"),
    item("c2", "2026-12-06", "08:00:00", "10:00:00", "completed"),
    item("c1", "2026-11-28", "08:00:00", "10:00:00"),
  ];
  const coaches = [
    { code: "PEAGC-TP/GI-01", id: "c1", label: "ผู้สอนเอ", memberId: "m1" },
    { id: "c2", label: "ผู้สอนบี" },
    { id: "c3", label: "ผู้สอนซี" },
  ];
  const rows = coachPayRows(items, coaches, new Map([["c1", 500], ["c3", 300]]), "2026-12", now);

  it("counts only what is taught: not cancelled, not draft, already over", () => {
    const first = rows.find((row) => row.coachId === "c1");
    expect(first).toMatchObject({ amount: 1250, classes: 2, code: "PEAGC-TP/GI-01", hours: 2.5, memberId: "m1", planned: 1, rate: 500 });
  });
  it("matches what /coach shows as ชั่วโมงสอน", () => {
    const view = monthlyTeaching(items, "c1", "2026-12", now);
    expect(rows.find((row) => row.coachId === "c1")?.hours).toBe(view.taughtHours);
  });
  it("keeps instructors without a rate, with no amount", () => {
    expect(rows.find((row) => row.coachId === "c2")).toMatchObject({ amount: null, classes: 1, hours: 2, rate: null });
  });
  it("lists an instructor with a rate and nothing taught", () => {
    expect(rows.find((row) => row.coachId === "c3")).toMatchObject({ amount: 0, classes: 0, hours: 0 });
  });
  it("sums up, and counts who still needs a rate", () => {
    expect(coachPayTotals(rows)).toEqual({ amount: 1250, classes: 3, hours: 4.5, noRate: 1 });
  });
  it("writes the CSV with numbers and a total line", () => {
    const csv = coachPayCsvRows(rows);
    expect(csv.header[0]).toBe("ผู้สอน");
    expect(csv.rows.at(-1)).toEqual(["รวม", "", 3, 4.5, "", 1250]);
    expect(csv.rows.find((cells) => cells[0] === "ผู้สอนบี")?.[4]).toBe("ยังไม่ได้ตั้ง");
  });
  it("keeps hours of an instructor no longer listed", () => {
    const gone = coachPayRows([item("old", "2026-12-01", "08:00", "09:00")], [], new Map(), "2026-12", now);
    expect(gone).toHaveLength(1);
    expect(gone[0].hours).toBe(1);
  });
});

describe("pay helpers", () => {
  it("rounds baht to the satang", () => {
    expect(teachingPay(1.33, 333.33)).toBe(443.33);
    expect(teachingPay(2.5, 500)).toBe(1250);
  });
  it("reads the month from the address", () => {
    expect(payMonth("2026-11", "2026-12")).toBe("2026-11");
    expect(payMonth("2026-13", "2026-12")).toBe("2026-12");
    expect(payMonth(undefined, "2026-12")).toBe("2026-12");
  });
  it("offers the last 12 months, newest first, across the year", () => {
    const options = payMonthOptions("2026-02");
    expect(options).toHaveLength(12);
    expect(options[0].value).toBe("2026-02");
    expect(options[2].value).toBe("2025-12");
  });
  it("reads the rate typed by staff", () => {
    expect(parseHourlyRate("")).toEqual({ rate: null });
    expect(parseHourlyRate("1,500")).toEqual({ rate: 1500 });
    expect(parseHourlyRate("450.5")).toEqual({ rate: 450.5 });
    expect(parseHourlyRate("-1")).toEqual({ error: "INVALID_RATE" });
    expect(parseHourlyRate("12.345")).toEqual({ error: "INVALID_RATE" });
    expect(parseHourlyRate("100001")).toEqual({ error: "INVALID_RATE" });
  });
});
