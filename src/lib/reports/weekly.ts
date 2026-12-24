// "แนวโน้มรายสัปดาห์" on the reports page: rows of public.weekly_teaching_figures (migration
// 20261224150000) turned into the three single-series charts the committee reads. Pure, so it is
// unit-tested; the read is in components/reports-weekly-trends.tsx.

export type WeeklyFigure = {
  avg_stars: number | string | null;
  came: number;
  classes: number;
  hours: number | string;
  marked: number;
  ratings: number;
  week_start: string;
};

/** One column: `value` null = nothing to show that week (no ticks, no stars). */
export type WeeklyPoint = { detail: string; label: string; longLabel: string; value: number | null; week: string };

export type WeeklyTrend = {
  attendance: WeeklyPoint[];
  hours: WeeklyPoint[];
  stars: WeeklyPoint[];
  /** the whole span, for the headline line under each title */
  totals: { came: number; classes: number; hours: number; marked: number; ratings: number; stars: number | null };
};

const shortMonths = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "8 ธ.ค." for the Monday of a week ("YYYY-MM-DD"). */
export function weekLabel(week: string) {
  const [, month, day] = week.split("-").map(Number);
  return `${day} ${shortMonths[month - 1]}`;
}

/** "สัปดาห์ 8–14 ธ.ค." (or across months, "29 ธ.ค.–4 ม.ค."). */
export function weekLongLabel(week: string) {
  const start = new Date(`${week}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const startMonth = start.getUTCMonth();
  const endMonth = end.getUTCMonth();
  const left = startMonth === endMonth ? `${start.getUTCDate()}` : `${start.getUTCDate()} ${shortMonths[startMonth]}`;
  return `สัปดาห์ ${left}–${end.getUTCDate()} ${shortMonths[endMonth]}`;
}

/** Percent that came of the seats that were ticked; null when none were ticked. */
export function attendanceRate(marked: number, came: number) {
  return marked > 0 ? Math.round((came / marked) * 1000) / 10 : null;
}

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const hoursText = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 1 });

export function weeklyTrend(rows: readonly WeeklyFigure[]): WeeklyTrend {
  const sorted = [...rows].sort((a, b) => a.week_start.localeCompare(b.week_start));
  const base = (row: WeeklyFigure) => ({ label: weekLabel(row.week_start), longLabel: weekLongLabel(row.week_start), week: row.week_start });
  let starSum = 0;
  const totals = { came: 0, classes: 0, hours: 0, marked: 0, ratings: 0, stars: null as number | null };
  for (const row of sorted) {
    totals.came += row.came;
    totals.classes += row.classes;
    totals.hours += Number(row.hours);
    totals.marked += row.marked;
    totals.ratings += row.ratings;
    if (row.avg_stars !== null) starSum += Number(row.avg_stars) * row.ratings;
  }
  totals.hours = round(totals.hours, 1);
  totals.stars = totals.ratings ? round(starSum / totals.ratings) : null;

  return {
    attendance: sorted.map((row) => ({
      ...base(row),
      detail: row.marked ? `มา ${row.came} จาก ${row.marked} ที่เช็กชื่อ` : "ยังไม่มีการเช็กชื่อ",
      value: attendanceRate(row.marked, row.came),
    })),
    hours: sorted.map((row) => ({
      ...base(row),
      detail: `${row.classes} คาบและรอบ`,
      value: Number(row.hours),
    })),
    stars: sorted.map((row) => ({
      ...base(row),
      detail: row.ratings ? `จากผู้ให้คะแนน ${row.ratings} คน` : "ยังไม่มีคะแนน",
      value: row.avg_stars === null || !row.ratings ? null : Number(row.avg_stars),
    })),
    totals,
  };
}

export { hoursText as formatWeeklyHours };

/** Preview (bypass mode): twelve made-up weeks ending on `lastWeek`. */
export function sampleWeeklyFigures(lastWeek: string): WeeklyFigure[] {
  const end = new Date(`${lastWeek}T00:00:00Z`).getTime();
  const shape = [6, 8, 7, 9, 10, 8, 11, 12, 10, 12, 13, 4];
  return shape.map((classes, index) => {
    const week = new Date(end - (shape.length - 1 - index) * 7 * 86_400_000).toISOString().slice(0, 10);
    const marked = classes * 8;
    const came = Math.round(marked * (0.78 + (index % 4) * 0.04));
    return { avg_stars: index === shape.length - 1 ? null : 4.2 + (index % 3) * 0.2, came, classes, hours: classes * 1.5, marked, ratings: index === shape.length - 1 ? 0 : classes * 3, week_start: week };
  });
}
