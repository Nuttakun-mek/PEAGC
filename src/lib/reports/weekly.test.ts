import { describe, expect, it } from "vitest";

import { attendanceRate, sampleWeeklyFigures, weekLabel, weekLongLabel, weeklyTrend } from "./weekly";

describe("weekly labels", () => {
  it("names a week by its Monday and its span", () => {
    expect(weekLabel("2026-12-07")).toBe("7 ธ.ค.");
    expect(weekLongLabel("2026-12-07")).toBe("สัปดาห์ 7–13 ธ.ค.");
    expect(weekLongLabel("2026-12-28")).toBe("สัปดาห์ 28 ธ.ค.–3 ม.ค.");
  });
});

describe("attendanceRate", () => {
  it("is null when nobody was ticked", () => {
    expect(attendanceRate(0, 0)).toBeNull();
    expect(attendanceRate(3, 2)).toBe(66.7);
  });
});

describe("weeklyTrend", () => {
  it("keeps empty weeks as gaps and weights the stars by how many gave them", () => {
    const trend = weeklyTrend([
      { avg_stars: null, came: 0, classes: 0, hours: 0, marked: 0, ratings: 0, week_start: "2026-12-14" },
      { avg_stars: "4.00", came: 1, classes: 1, hours: "1.50", marked: 2, ratings: 1, week_start: "2026-12-07" },
      { avg_stars: "5.00", came: 3, classes: 2, hours: "3.00", marked: 3, ratings: 3, week_start: "2026-11-30" },
    ]);
    expect(trend.attendance.map((point) => point.value)).toEqual([100, 50, null]);
    expect(trend.stars.map((point) => point.value)).toEqual([5, 4, null]);
    expect(trend.hours.map((point) => point.value)).toEqual([3, 1.5, 0]);
    expect(trend.totals).toEqual({ came: 4, classes: 3, hours: 4.5, marked: 5, ratings: 4, stars: 4.75 });
    expect(trend.attendance[2].detail).toBe("ยังไม่มีการเช็กชื่อ");
  });

  it("the preview has twelve weeks ending on the given Monday", () => {
    const sample = sampleWeeklyFigures("2026-12-21");
    expect(sample).toHaveLength(12);
    expect(sample[11].week_start).toBe("2026-12-21");
    expect(sample[0].week_start).toBe("2026-10-05");
  });
});
