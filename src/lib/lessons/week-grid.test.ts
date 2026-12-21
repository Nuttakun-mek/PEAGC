import { describe, expect, it } from "vitest";

import { planSlots } from "./booking";
import { gridHours, gridScale, placeDay } from "./week-grid";

const slot = (start_time: string, end_time: string) => ({ end_time, start_time });

describe("gridHours", () => {
  it("shows 8:00–20:00 when nothing is outside", () => {
    expect(gridHours([slot("17:00:00", "18:00:00")])).toMatchObject({ from: 8, to: 20 });
    expect(gridHours([]).hours).toHaveLength(12);
  });
  it("grows for early and late rounds", () => {
    expect(gridHours([slot("06:30", "07:30"), slot("19:30", "21:15")])).toMatchObject({ from: 6, to: 22 });
  });
});

describe("gridScale", () => {
  const hours = [16, 17, 18, 19, 20];
  it("draws hours without a round low, and gives every one-hour round the same height", () => {
    const scale = gridScale([slot("18:15", "19:15")], 16, hours);
    expect(scale.height(16)).toBeLessThan(scale.height(18));
    expect(scale.height(18)).toBe(scale.height(19));
    expect(scale.at(195) - scale.at(135)).toBeCloseTo(scale.height(18)); // 18:15–19:15
    expect(scale.at(120)).toBeCloseTo(scale.height(16) + scale.height(17));
    expect(scale.at(300)).toBeCloseTo(hours.reduce((sum, hour) => sum + scale.height(hour), 0));
  });
  it("a round that ends on the hour leaves the next hour low", () => {
    const scale = gridScale([slot("17:00", "18:00")], 16, hours);
    expect(scale.height(18)).toBe(scale.height(16));
  });
  it("an empty week keeps every hour the same", () => {
    expect(new Set(hours.map(gridScale([], 16, hours).height)).size).toBe(1);
  });
});

describe("placeDay", () => {
  it("stacks rounds that follow each other in one lane", () => {
    const placed = placeDay([slot("17:00", "18:00"), slot("18:00", "19:00")], 8);
    expect(placed.map(({ lane, lanes, minutes, top }) => [lane, lanes, minutes, top])).toEqual([
      [0, 1, 60, 540],
      [0, 1, 60, 600],
    ]);
  });
  it("puts overlapping rounds side by side, only in their own cluster", () => {
    const placed = placeDay([slot("16:30", "18:00"), slot("17:00", "18:00"), slot("19:00", "20:00")], 8);
    expect(placed.map(({ lane, lanes }) => [lane, lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 1],
    ]);
  });
});

describe("planSlots skip dates", () => {
  it("leaves out the days with no class", () => {
    const plan = planSlots({ from: "2026-12-21", skipDates: ["2026-12-28"], times: [slot("17:00", "18:00")], to: "2027-01-04", weekdays: [1] });
    expect("items" in plan && plan.items.map((item) => item.lesson_date)).toEqual(["2026-12-21", "2027-01-04"]);
  });
});
