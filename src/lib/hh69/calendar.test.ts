import { describe, expect, it } from "vitest";

import {
  hh69AddDaysTo,
  hh69AddMonths,
  hh69BuddhistYear,
  hh69DaysInMonth,
  hh69MonthGrid,
  hh69MonthTitle,
  hh69SpokenDate,
  hh69TodayInBangkok,
  hh69WeekdayOf,
} from "./calendar";

/** The weekday a date really has, from the platform's own calendar in Bangkok. */
const realWeekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", weekday: "short" });
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

describe("calendar frame matches the real calendar", () => {
  it("puts every day of 2026–2032 under its true weekday", () => {
    for (let date = "2026-01-01"; date <= "2032-12-31"; date = hh69AddDaysTo(date, 1)) {
      const truth = WEEKDAYS.indexOf(realWeekday.format(new Date(`${date}T12:00:00+07:00`)));
      expect(hh69WeekdayOf(date), date).toBe(truth);
    }
  });

  it("lays every month out Sunday first, each date exactly once, in six weeks", () => {
    for (let month = { month: 1, year: 2026 }; month.year <= 2030; month = hh69AddMonths(month, 1)) {
      const weeks = hh69MonthGrid(month);
      expect(weeks).toHaveLength(6);
      const days = weeks.flat();
      days.forEach((day, index) => expect(day.weekday).toBe(index % 7));
      days.forEach((day) => expect(hh69WeekdayOf(day.date)).toBe(day.weekday));
      const inMonth = days.filter((day) => day.inMonth).map((day) => day.day);
      expect(inMonth).toEqual(Array.from({ length: hh69DaysInMonth(month) }, (_, index) => index + 1));
    }
  });

  it("knows known dates", () => {
    // 1 Jan 2027 is a Friday; 16 Dec 2026 a Wednesday; 13 Apr 2027 (Songkran) a Tuesday.
    expect(hh69WeekdayOf("2027-01-01")).toBe(5);
    expect(hh69WeekdayOf("2026-12-16")).toBe(3);
    expect(hh69WeekdayOf("2027-04-13")).toBe(2);
    // December 2026 starts on a Tuesday: the first row begins with 29 and 30 November.
    expect(hh69MonthGrid({ month: 12, year: 2026 })[0].map((day) => day.day)).toEqual([29, 30, 1, 2, 3, 4, 5]);
  });

  it("has leap years right", () => {
    expect(hh69DaysInMonth({ month: 2, year: 2028 })).toBe(29);
    expect(hh69DaysInMonth({ month: 2, year: 2027 })).toBe(28);
    expect(hh69DaysInMonth({ month: 2, year: 2100 })).toBe(28);
    expect(hh69DaysInMonth({ month: 2, year: 2000 })).toBe(29);
  });
});

describe("Thai month names and Buddhist-era years", () => {
  it("titles months like a Thai calendar", () => {
    expect(hh69BuddhistYear(2026)).toBe(2569);
    expect(hh69MonthTitle({ month: 12, year: 2026 })).toBe("ธันวาคม 2569");
    expect(hh69MonthTitle({ month: 1, year: 2027 })).toBe("มกราคม 2570");
    expect(hh69SpokenDate("2026-12-16")).toBe("วันพุธที่ 16 ธันวาคม 2569");
  });

  it("pages across the year boundary", () => {
    expect(hh69AddMonths({ month: 12, year: 2026 }, 1)).toEqual({ month: 1, year: 2027 });
    expect(hh69AddMonths({ month: 1, year: 2027 }, -1)).toEqual({ month: 12, year: 2026 });
    expect(hh69AddMonths({ month: 3, year: 2027 }, -14)).toEqual({ month: 1, year: 2026 });
  });

  it("takes today from Bangkok, not UTC", () => {
    // 20:00 UTC on 2 Dec is already 3 Dec in Bangkok.
    expect(hh69TodayInBangkok(Date.parse("2026-12-02T20:00:00Z"))).toBe("2026-12-03");
  });
});
