/**
 * Weekly courses. A cohort is a course of `session_count` sessions (ครั้ง), e.g. 10. A round is a
 * class group (กลุ่มเรียน): its starts_at / ends_at are the FIRST session and the group meets on the
 * same weekday and time every week until all sessions are done. Dates in skip_dates (Bangkok
 * "YYYY-MM-DD", e.g. public holidays) have no class and push the group one week later.
 *
 * An applicant books a group, not sessions: 10 sessions is how long the course runs. Thailand has
 * no daylight saving, so Bangkok is always +07:00.
 */

/** The schedule fields of a cohort (hh69.cohorts and the public availability payload). */
export type Hh69Schedule = { session_count: number; skip_dates: string[] };

export type Hh69Session = {
  /** 1-based session number (ครั้งที่). */
  index: number;
  /** Bangkok date "YYYY-MM-DD". */
  date: string;
  startsAt: string;
  endsAt: string;
};

export const HH69_DEFAULT_SESSION_COUNT = 10;
export const HH69_MAX_SESSION_COUNT = 52;
export const HH69_MAX_SKIP_DATES = 60;

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const hh69Weekdays = ["วันอาทิตย์", "วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์"] as const;
/** Order of class groups in lists: Monday first. */
export const hh69WeekdayOrder = [1, 2, 3, 4, 5, 6, 0] as const;

/** A real calendar date "YYYY-MM-DD" (2027-02-30 is not). */
export function hh69IsDate(value: string) {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Schedule of a cohort; a row read before migration 20261203110000 gets the defaults. */
export function hh69Schedule(cohort: { session_count?: unknown; skip_dates?: unknown } | null | undefined): Hh69Schedule {
  const count = Number(cohort?.session_count);
  const skip = Array.isArray(cohort?.skip_dates) ? cohort.skip_dates : [];
  return {
    session_count: Number.isInteger(count) && count >= 1 && count <= HH69_MAX_SESSION_COUNT ? count : HH69_DEFAULT_SESSION_COUNT,
    skip_dates: [...new Set(skip.filter((value): value is string => typeof value === "string" && hh69IsDate(value)))].sort(),
  };
}

/** Bangkok calendar date of an instant. */
export function hh69BangkokDate(iso: string) {
  return new Date(new Date(iso).getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

/** Weekday (0 = Sunday) of an instant in Bangkok. */
export function hh69BangkokWeekday(iso: string) {
  return new Date(new Date(iso).getTime() + BANGKOK_OFFSET_MS).getUTCDay();
}

/** "วันจันทร์" for the Bangkok weekday of an instant. */
export function hh69WeekdayName(iso: string) {
  return hh69Weekdays[hh69BangkokWeekday(iso)] ?? "";
}

function walkSeries(round: { starts_at: string; ends_at: string }, sessionCount: number, skipDates: readonly string[]) {
  const skip = new Set(skipDates);
  const start = new Date(round.starts_at).getTime();
  const length = new Date(round.ends_at).getTime() - start;
  const count = Math.max(1, Math.min(HH69_MAX_SESSION_COUNT, Math.floor(sessionCount)));
  const sessions: Hh69Session[] = [];
  const skipped: string[] = [];
  if (Number.isNaN(start) || Number.isNaN(length)) return { sessions, skipped };
  // At most count + skipDates weeks can be needed; the extra bound stops a runaway loop.
  for (let week = 0; sessions.length < count && week < count + skip.size + 1; week += 1) {
    const startsAtMs = start + week * WEEK_MS;
    const startsAt = new Date(startsAtMs).toISOString();
    const date = hh69BangkokDate(startsAt);
    if (skip.has(date)) {
      skipped.push(date);
      continue;
    }
    sessions.push({ date, endsAt: new Date(startsAtMs + length).toISOString(), index: sessions.length + 1, startsAt });
  }
  return { sessions, skipped };
}

/**
 * Every session of a class group, in order: `sessionCount` sessions, one a week from the first;
 * a week whose date is in `skipDates` is left out and the group runs one week longer instead.
 */
export function hh69SeriesSessions(round: { starts_at: string; ends_at: string }, sessionCount: number, skipDates: readonly string[] = []): Hh69Session[] {
  return walkSeries(round, sessionCount, skipDates).sessions;
}

/** Every session of a class group under its cohort's schedule. */
export function hh69RoundSessions(round: { starts_at: string; ends_at: string }, schedule: Hh69Schedule): Hh69Session[] {
  return hh69SeriesSessions(round, schedule.session_count, schedule.skip_dates);
}

/** Skip dates that actually fell on this group (no class that week). */
export function hh69RoundSkipped(round: { starts_at: string; ends_at: string }, schedule: Hh69Schedule) {
  return walkSeries(round, schedule.session_count, schedule.skip_dates).skipped;
}

/** Minutes after Bangkok midnight. */
function bangkokMinutes(iso: string) {
  const ms = new Date(iso).getTime() + BANGKOK_OFFSET_MS;
  return Math.floor((((ms % DAY_MS) + DAY_MS) % DAY_MS) / 60_000);
}

/** Display order of class groups: weekday (Monday first), then time of day, then first session. */
export function hh69OrderRounds<T extends { id: string; starts_at: string }>(rounds: readonly T[]): T[] {
  const dayRank = (iso: string) => hh69WeekdayOrder.indexOf(hh69BangkokWeekday(iso) as (typeof hh69WeekdayOrder)[number]);
  return [...rounds].sort(
    (a, b) =>
      dayRank(a.starts_at) - dayRank(b.starts_at) ||
      bangkokMinutes(a.starts_at) - bangkokMinutes(b.starts_at) ||
      Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
      a.id.localeCompare(b.id),
  );
}

/** Holiday / no-class dates posted by the cohort form: real dates, no repeats, sorted. */
export function hh69ParseSkipDates(values: readonly string[]): { dates: string[] } | { error: "invalid" | "too-many" } {
  const dates = new Set<string>();
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    if (!hh69IsDate(value)) return { error: "invalid" };
    dates.add(value);
  }
  if (dates.size > HH69_MAX_SKIP_DATES) return { error: "too-many" };
  return { dates: [...dates].sort() };
}

// ---------- Thai labels ----------

const dayMonth = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
const dayMonthYear = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "Asia/Bangkok", year: "2-digit" });

function atNoon(date: string) {
  return new Date(`${date}T12:00:00+07:00`);
}

/** "2027-01-05" → "5 ม.ค." (or "5 ม.ค. 70" with the year). */
export function hh69SessionDate(date: string, { year = false } = {}) {
  if (!hh69IsDate(date)) return date;
  return (year ? dayMonthYear : dayMonth).format(atNoon(date));
}

/** "5 ม.ค. 70 – 23 ก.พ. 70" for a group, or one date when it meets once. */
export function hh69SeriesRange(sessions: readonly Pick<Hh69Session, "date">[]) {
  if (!sessions.length) return "";
  const first = hh69SessionDate(sessions[0].date, { year: true });
  if (sessions.length === 1) return first;
  return `${first} – ${hh69SessionDate(sessions[sessions.length - 1].date, { year: true })}`;
}

/** "10 ครั้ง · 5 ม.ค. 70 – 9 มี.ค. 70". */
export function hh69SeriesSummary(sessions: readonly Pick<Hh69Session, "date">[]) {
  return sessions.length ? `${sessions.length} ครั้ง · ${hh69SeriesRange(sessions)}` : "";
}

/** "5 ม.ค., 12 ม.ค., 19 ม.ค. …" (with the year on every date when the course crosses New Year). */
export function hh69SessionDateList(sessions: readonly Pick<Hh69Session, "date">[]) {
  const spansYears = sessions.length > 1 && sessions[0].date.slice(0, 4) !== sessions[sessions.length - 1].date.slice(0, 4);
  return sessions.map((session) => hh69SessionDate(session.date, { year: spansYears })).join(", ");
}

/** "เรียน 10 ครั้ง: 5 ม.ค., 12 ม.ค., …". */
export function hh69SessionsText(sessions: readonly Pick<Hh69Session, "date">[]) {
  return `เรียน ${sessions.length} ครั้ง: ${hh69SessionDateList(sessions)}`;
}
