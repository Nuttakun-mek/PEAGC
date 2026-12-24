import { describe, expect, it } from "vitest";

import { type CoachAwayConflict, awayConflictSummary, awayDayCount, awayOn, isAwayOn, isCoachAwayError, parseAwayDays, upcomingAway } from "./coach-away";
import { rpcErrorMessage } from "./errors";

const row = (id: string, starts_on: string, ends_on: string) => ({ coach_id: "c1", ends_on, id, reason: null, starts_on });

describe("parseAwayDays", () => {
  const today = "2026-12-22";
  it("takes one day when the end is left empty", () => {
    expect(parseAwayDays("2026-12-24", "", today)).toEqual({ from: "2026-12-24", to: "2026-12-24" });
  });
  it("takes a range from today on", () => {
    expect(parseAwayDays("2026-12-22", "2026-12-31", today)).toEqual({ from: "2026-12-22", to: "2026-12-31" });
  });
  it("refuses a past start, an end before the start and junk", () => {
    expect(parseAwayDays("2026-12-21", "", today)).toEqual({ error: "AWAY_PAST" });
    expect(parseAwayDays("2026-12-30", "2026-12-24", today)).toEqual({ error: "INVALID_DATE" });
    expect(parseAwayDays("พรุ่งนี้", "", today)).toEqual({ error: "INVALID_DATE" });
  });
  it("allows 93 days and no more, like the database", () => {
    expect(parseAwayDays("2027-01-01", "2027-04-03", today)).toEqual({ from: "2027-01-01", to: "2027-04-03" });
    expect(parseAwayDays("2027-01-01", "2027-04-04", today)).toEqual({ error: "AWAY_TOO_LONG" });
  });
});

describe("away days", () => {
  const rows = [row("b", "2026-12-28", "2026-12-30"), row("a", "2026-12-20", "2026-12-21"), row("c", "2026-12-24", "2026-12-24")];
  it("knows which days are covered, both ends included", () => {
    expect(isAwayOn(rows, "2026-12-28")).toBe(true);
    expect(isAwayOn(rows, "2026-12-30")).toBe(true);
    expect(isAwayOn(rows, "2026-12-25")).toBe(false);
    expect(awayOn(rows, "2026-12-24")?.id).toBe("c");
    expect(awayOn(rows, "2026-12-31")).toBeNull();
  });
  it("lists what is not over yet, soonest first", () => {
    expect(upcomingAway(rows, "2026-12-22").map((item) => item.id)).toEqual(["c", "b"]);
    expect(upcomingAway(rows, "2026-12-21").map((item) => item.id)).toEqual(["a", "c", "b"]);
  });
  it("counts the days of an entry", () => {
    expect(awayDayCount(row("x", "2026-12-24", "2026-12-24"))).toBe(1);
    expect(awayDayCount(row("x", "2026-12-28", "2027-01-02"))).toBe(6);
  });
});

describe("awayConflictSummary", () => {
  const clash = (item_id: string, starts_at: string, coach_label: string): CoachAwayConflict => ({
    away_id: "a1", coach_id: "c1", coach_label, ends_at: starts_at, item_id, kind: "class", starts_at, title: "คาบทดสอบ",
  });
  it("is null when nothing clashes", () => {
    expect(awayConflictSummary([])).toBeNull();
  });
  it("counts, names each instructor once and opens the first", () => {
    const summary = awayConflictSummary([clash("2", "2026-12-25T10:00:00Z", "ผู้สอนบี"), clash("1", "2026-12-24T10:00:00Z", "ผู้สอนเอ"), clash("3", "2026-12-26T10:00:00Z", "ผู้สอนบี")]);
    expect(summary?.count).toBe(3);
    expect(summary?.first.item_id).toBe("1");
    expect(summary?.coaches).toEqual(["ผู้สอนเอ", "ผู้สอนบี"]);
  });
});

describe("COACH_AWAY", () => {
  it("is recognised in a database error and has a Thai message", () => {
    expect(isCoachAwayError({ message: "COACH_AWAY" })).toBe(true);
    expect(isCoachAwayError({ message: "COACH_BUSY" })).toBe(false);
    expect(isCoachAwayError(null)).toBe(false);
    expect(rpcErrorMessage("COACH_AWAY")).toContain("ไม่ว่าง");
    expect(rpcErrorMessage("AWAY_OVERLAP")).toContain("วันที่ไม่ว่าง");
  });
});
