import { describe, expect, it } from "vitest";

import { formatStars, ratingPeriodBounds, ratingTables } from "./class-ratings";

describe("ratingPeriodBounds", () => {
  it("turns inclusive Bangkok dates into [from, to) instants", () => {
    expect(ratingPeriodBounds("2026-01-01", "2026-12-31")).toEqual({ fromAt: "2025-12-31T17:00:00.000Z", toAt: "2026-12-31T17:00:00.000Z" });
  });
});

describe("ratingTables", () => {
  it("splits instructors and projects, most ratings first, averages as numbers", () => {
    const tables = ratingTables([
      { average: "4.50", label: "โปร ข", ratings: 2, scope: "coach" },
      { average: "3.00", label: "โปร ก", ratings: 5, scope: "coach" },
      { average: "3.43", label: "โครงการ", ratings: 7, scope: "project" },
    ]);
    expect(tables.coaches).toEqual([
      { average: 3, label: "โปร ก", ratings: 5 },
      { average: 4.5, label: "โปร ข", ratings: 2 },
    ]);
    expect(tables.projects).toEqual([{ average: 3.43, label: "โครงการ", ratings: 7 }]);
  });
});

describe("formatStars", () => {
  it("shows one decimal", () => {
    expect(formatStars(4.5)).toBe("4.5");
    expect(formatStars(3.43)).toBe("3.4");
    expect(formatStars(5)).toBe("5.0");
  });
});
