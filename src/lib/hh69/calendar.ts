/**
 * The month grid behind the calendar frames of the sign-up pages (src/components/hh69/calendar.tsx).
 * Pure date arithmetic on "YYYY-MM-DD" strings in UTC, so the weekday of a date never depends on
 * the browser's time zone; Thai month names and Buddhist-era years (พ.ศ. = ค.ศ. + 543) like a Thai
 * wall calendar, weeks starting on Sunday.
 */

import { hh69IsDate } from "./series";

export type Hh69Month = { month: number; year: number };
export type Hh69CalendarDay = { date: string; day: number; inMonth: boolean; weekday: number };

const DAY_MS = 86_400_000;

export const HH69_THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
] as const;

/** Column heads, Sunday first. */
export const HH69_WEEKDAY_HEADS = [
  { long: "วันอาทิตย์", short: "อา" },
  { long: "วันจันทร์", short: "จ" },
  { long: "วันอังคาร", short: "อ" },
  { long: "วันพุธ", short: "พ" },
  { long: "วันพฤหัสบดี", short: "พฤ" },
  { long: "วันศุกร์", short: "ศ" },
  { long: "วันเสาร์", short: "ส" },
] as const;

const pad = (value: number) => String(value).padStart(2, "0");

/** Buddhist-era year (2026 → 2569). */
export function hh69BuddhistYear(year: number) {
  return year + 543;
}

export function hh69DateOf(year: number, month: number, day: number) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function utc(date: string) {
  return Date.parse(`${date}T00:00:00Z`);
}

/** "2026-12-31" + 1 → "2027-01-01". */
export function hh69AddDaysTo(date: string, days: number) {
  return new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Weekday of a calendar date, 0 = Sunday. */
export function hh69WeekdayOf(date: string) {
  return new Date(utc(date)).getUTCDay();
}

export function hh69DaysInMonth({ month, year }: Hh69Month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function hh69MonthOf(date: string): Hh69Month {
  return { month: Number(date.slice(5, 7)), year: Number(date.slice(0, 4)) };
}

export function hh69AddMonths({ month, year }: Hh69Month, count: number): Hh69Month {
  const index = year * 12 + (month - 1) + count;
  return { month: (index % 12) + 1, year: Math.floor(index / 12) };
}

export function hh69SameMonth(a: Hh69Month, b: Hh69Month) {
  return a.month === b.month && a.year === b.year;
}

/** "ธันวาคม 2569". */
export function hh69MonthTitle({ month, year }: Hh69Month) {
  return `${HH69_THAI_MONTHS[month - 1]} ${hh69BuddhistYear(year)}`;
}

/** "วันพุธที่ 16 ธันวาคม 2569" for a day button's accessible name. */
export function hh69SpokenDate(date: string) {
  if (!hh69IsDate(date)) return "";
  const { month, year } = hh69MonthOf(date);
  return `${HH69_WEEKDAY_HEADS[hh69WeekdayOf(date)].long}ที่ ${Number(date.slice(8, 10))} ${HH69_THAI_MONTHS[month - 1]} ${hh69BuddhistYear(year)}`;
}

/**
 * Six weeks of seven days (Sunday first) covering the month, with the end of the month before and
 * the start of the month after filling the first and last weeks. Always six rows, so the frame
 * keeps its height while paging through months.
 */
export function hh69MonthGrid(month: Hh69Month): Hh69CalendarDay[][] {
  const first = hh69DateOf(month.year, month.month, 1);
  const start = hh69AddDaysTo(first, -hh69WeekdayOf(first));
  const weeks: Hh69CalendarDay[][] = [];
  for (let week = 0; week < 6; week += 1) {
    const days: Hh69CalendarDay[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const date = hh69AddDaysTo(start, week * 7 + weekday);
      days.push({ date, day: Number(date.slice(8, 10)), inMonth: hh69SameMonth(hh69MonthOf(date), month), weekday });
    }
    weeks.push(days);
  }
  return weeks;
}

/** Today's date in Bangkok. */
export function hh69TodayInBangkok(nowMs = Date.now()) {
  return new Date(nowMs + 7 * 3_600_000).toISOString().slice(0, 10);
}
