import { describe, expect, it } from "vitest";

import { hh69CanMarkAttendance, hh69CheckinText, hh69LiveSeats, hh69MondayOf, hh69OffScheduleName, hh69PlanSessions, hh69SessionState, hh69WeekRange } from "./session-plan";

describe("hh69PlanSessions", () => {
  it("lists every regular session of every group (Mon+Thu, 4 sessions)", () => {
    const plan = hh69PlanSessions(
      [{ ends_at: "2026-12-21T11:00:00.000Z", id: "r1", starts_at: "2026-12-21T10:00:00.000Z", weekdays: [1, 4] }],
      { session_count: 4, skip_dates: [] },
    );
    expect(plan.map((row) => [row.index, row.starts_at.slice(0, 10)])).toEqual([
      [1, "2026-12-21"],
      [2, "2026-12-24"],
      [3, "2026-12-28"],
      [4, "2026-12-31"],
    ]);
    expect(plan.every((row) => row.round_id === "r1")).toBe(true);
  });

  it("skips holidays and meets once more at the end instead", () => {
    const plan = hh69PlanSessions(
      [{ ends_at: "2026-12-21T11:00:00.000Z", id: "r1", starts_at: "2026-12-21T10:00:00.000Z", weekdays: [1, 4] }],
      { session_count: 2, skip_dates: ["2026-12-24"] },
    );
    expect(plan.map((row) => row.starts_at.slice(0, 10))).toEqual(["2026-12-21", "2026-12-28"]);
  });
});

describe("hh69SessionState", () => {
  const pair = { capacity: 2, min_to_run: 2, status: "scheduled" };
  it("tells full, short and cancelled apart", () => {
    expect(hh69SessionState(pair, 2)).toBe("full");
    expect(hh69SessionState(pair, 1)).toBe("short");
    expect(hh69SessionState(pair, 0)).toBe("short");
    expect(hh69SessionState({ ...pair, status: "cancelled" }, 2)).toBe("cancelled");
    expect(hh69SessionState({ capacity: 4, min_to_run: 2, status: "scheduled" }, 3)).toBe("open");
  });
});

describe("hh69LiveSeats", () => {
  it("drops cancelled seats", () => {
    expect(hh69LiveSeats([{ status: "booked" }, { status: "cancelled" }, { status: "absent" }]).length).toBe(2);
  });
});

describe("hh69CanMarkAttendance", () => {
  it("opens 30 minutes before the start", () => {
    const start = "2026-12-21T10:00:00.000Z";
    expect(hh69CanMarkAttendance(start, new Date("2026-12-21T09:29:00.000Z"))).toBe(false);
    expect(hh69CanMarkAttendance(start, new Date("2026-12-21T09:30:00.000Z"))).toBe(true);
  });

  it("follows the project's own time", () => {
    const start = "2026-12-21T10:00:00.000Z";
    expect(hh69CanMarkAttendance(start, new Date("2026-12-21T08:59:00.000Z"), 60)).toBe(false);
    expect(hh69CanMarkAttendance(start, new Date("2026-12-21T09:00:00.000Z"), 60)).toBe(true);
    expect(hh69CanMarkAttendance(start, new Date("2026-12-21T09:59:00.000Z"), 0)).toBe(false);
  });
});

it("says when check-in opens", () => {
  expect(hh69CheckinText([])).toBe("เช็กชื่อได้ตั้งแต่ 30 นาทีก่อนเริ่มคาบ");
  expect(hh69CheckinText([45, 45])).toBe("เช็กชื่อได้ตั้งแต่ 45 นาทีก่อนเริ่มคาบ");
  expect(hh69CheckinText([60])).toBe("เช็กชื่อได้ตั้งแต่ 1 ชม. ก่อนเริ่มคาบ");
  expect(hh69CheckinText([0])).toBe("เช็กชื่อได้ตั้งแต่เวลาเริ่มคาบ");
  expect(hh69CheckinText([0, 30])).toBe("เช็กชื่อได้เร็วสุด 30 นาทีก่อนเริ่มคาบ เวลาต่างกันตามโครงการ");
});

describe("hh69MondayOf / hh69WeekRange", () => {
  it("finds the Monday of a Bangkok week", () => {
    expect(hh69MondayOf("2026-12-19")).toBe("2026-12-14"); // Saturday
    expect(hh69MondayOf("2026-12-20")).toBe("2026-12-14"); // Sunday belongs to the week before
    expect(hh69MondayOf("2026-12-21")).toBe("2026-12-21");
  });

  it("covers Monday 00:00 to the next Monday 00:00 Bangkok time", () => {
    expect(hh69WeekRange("2026-12-21")).toEqual({ from: "2026-12-20T17:00:00.000Z", to: "2026-12-27T17:00:00.000Z" });
  });
});

it("names a class outside the schedule", () => {
  expect(hh69OffScheduleName({ is_extra: true })).toBe("คาบพิเศษ");
  expect(hh69OffScheduleName({})).toBe("คาบสำรอง"); // before migration 20261221100000
});
