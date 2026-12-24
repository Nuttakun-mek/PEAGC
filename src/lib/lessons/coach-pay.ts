// "สรุปค่าสอนรายเดือน": what each instructor taught in a month and what it comes to at their hourly
// rate (public.lesson_coach_pay, migration 20261223100000). Hours are counted exactly as /coach counts
// "ชั่วโมงสอน" (monthlyTeaching): club rounds and project classes that are not cancelled and have
// already ended. Pure, so it is unit-tested; the reads are in coach-pay-load.ts.
import { formatMonthLabel } from "./calendar";
import { monthlyTeaching, previousMonth } from "./coach-view";

/** A row of public.coach_pay_month: one club round or one project class of the month. */
export type CoachPayItem = {
  coach_id: string;
  end_time: string;
  item_id: string;
  kind: "class" | "round";
  lesson_date: string;
  start_time: string;
  status: string;
};

export type CoachPayCoach = { code?: string | null; id: string; label: string; memberId?: string | null };

/** Who may open the pay summary: lesson staff and the money roles (same as public._lesson_sees_pay). */
export const coachPayRoles = ["platform_owner", "club_admin", "committee", "finance_officer", "auditor"];

export type CoachPayRow = {
  /** null: no rate set yet */
  amount: number | null;
  /** classes and rounds already taught */
  classes: number;
  code: string | null;
  coachId: string;
  /** hours already taught */
  hours: number;
  /** the instructor's member record, where staff set the rate */
  memberId: string | null;
  name: string;
  /** classes and rounds of the month still to come (not paid yet) */
  planned: number;
  rate: number | null;
};

/** Baht for `hours` at `rate` per hour, to the satang. */
export function teachingPay(hours: number, rate: number) {
  return Math.round(hours * rate * 100) / 100;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "YYYY-MM" from the address, or `fallback`. */
export function payMonth(value: string | null | undefined, fallback: string) {
  return value && MONTH.test(value) ? value : fallback;
}

/** The month picker: this month and the 11 before it, newest first. */
export function payMonthOptions(current: string, count = 12) {
  const months = [current];
  while (months.length < count) months.push(previousMonth(months[months.length - 1]));
  return months.map((month) => ({ label: formatMonthLabel(`${month}-01`), value: month }));
}

/**
 * One row per instructor who taught or had something planned in the month, or has a rate. An item
 * of an instructor who is no longer listed keeps their id as the name, so no hour goes missing.
 */
export function coachPayRows(
  items: readonly CoachPayItem[],
  coaches: readonly CoachPayCoach[],
  rates: ReadonlyMap<string, number>,
  month: string,
  now: number = Date.now(),
): CoachPayRow[] {
  const byId = new Map(coaches.map((coach) => [coach.id, coach]));
  const ids = new Set([...items.map((item) => item.coach_id), ...rates.keys()]);
  const rows: CoachPayRow[] = [];
  for (const coachId of ids) {
    const coach = byId.get(coachId);
    if (!coach && !items.some((item) => item.coach_id === coachId)) continue;
    const taught = monthlyTeaching(items, coachId, month, now);
    if (!taught.rounds && !rates.has(coachId)) continue;
    const rate = rates.get(coachId) ?? null;
    rows.push({
      amount: rate === null ? null : teachingPay(taught.taughtHours, rate),
      classes: taught.taught,
      code: coach?.code ?? null,
      coachId,
      hours: taught.taughtHours,
      memberId: coach?.memberId ?? null,
      name: coach?.label ?? "ผู้สอนที่ไม่อยู่ในรายชื่อแล้ว",
      planned: taught.planned,
      rate,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "th") || a.coachId.localeCompare(b.coachId));
}

/** The table's last line: hours and baht of everyone, and how many have no rate yet. */
export function coachPayTotals(rows: readonly CoachPayRow[]) {
  return {
    amount: Math.round(rows.reduce((sum, row) => sum + (row.amount ?? 0), 0) * 100) / 100,
    classes: rows.reduce((sum, row) => sum + row.classes, 0),
    hours: Math.round(rows.reduce((sum, row) => sum + row.hours, 0) * 100) / 100,
    noRate: rows.filter((row) => row.rate === null && row.classes > 0).length,
  };
}

/** Header and rows of the CSV (numbers stay numbers, so the spreadsheet can add them up). */
export function coachPayCsvRows(rows: readonly CoachPayRow[]) {
  const totals = coachPayTotals(rows);
  return {
    header: ["ผู้สอน", "รหัสผู้สอน", "คาบที่สอนแล้ว", "ชั่วโมงที่สอนแล้ว", "ค่าสอนต่อชั่วโมง (บาท)", "ค่าสอน (บาท)"],
    rows: [
      ...rows.map((row) => [row.name, row.code ?? "", row.classes, row.hours, row.rate ?? "ยังไม่ได้ตั้ง", row.amount ?? ""]),
      ["รวม", "", totals.classes, totals.hours, "", totals.amount],
    ] as unknown[][],
  };
}

/** The rate typed in the member page: "" = clear it, otherwise a number of baht 0 to 100,000. */
export function parseHourlyRate(value: string): { rate: number | null } | { error: "INVALID_RATE" } {
  const text = value.replace(/,/g, "").trim();
  if (!text) return { rate: null };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { error: "INVALID_RATE" };
  const rate = Number(text);
  return rate <= 100_000 ? { rate } : { error: "INVALID_RATE" };
}
