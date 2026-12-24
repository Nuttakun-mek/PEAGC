/**
 * Pure helpers for the sign-up admin (/admin/enroll): tabs and links, link names, Bangkok time for
 * the form inputs, KPIs, booking filters and the Thai status texts. No server-only imports, so
 * vitest and client components can use them.
 *
 * Words on screen: โครงการ = a project (cohort in the code): one course of N weekly sessions with its
 * own link, page text, terms and sign-up window; กลุ่มเรียน = a class group (a round in the code)
 * that meets on one weekday and time every week; ครั้ง = one session.
 *
 * Pages: /admin/enroll lists the projects, /admin/enroll/new creates one, and
 * /admin/enroll/<cohort id>?tab=… is one project with its own tabs.
 */

import type { StatusTone } from "@/lib/status";

import { realNickname } from "./nickname";
import { hh69NoticeStatusText, hh69NoticeStatusTone } from "./notices";
import { HH69_MAX_SESSION_COUNT, HH69_MAX_SKIP_DATES, type Hh69Schedule, hh69BangkokDate as seriesDate, hh69RoundEvery, hh69SessionDate } from "./series";
import { HH69_ADMIN_PATH, type Hh69Booking, type Hh69Cohort, type Hh69RegMode, type Hh69Round, hh69CohortPath } from "./types";

// ---------- tabs and links ----------

/**
 * The views of one project (`?tab=`). Each belongs to one of the four tabs below; the views of a tab
 * show as a second row of links under it.
 */
export const hh69AdminViews = [
  { key: "overview", label: "สรุป" },
  { key: "credits", label: "ชั่วโมงเรียน" },
  { key: "rounds", label: "กลุ่มเรียนและจัดคู่" },
  { key: "bookings", label: "ผู้สมัคร" },
  { key: "waits", label: "คิวและประวัติย้าย" },
  { key: "sessions", label: "คาบเรียน" },
  { key: "settings", label: "ตั้งค่า" },
] as const;

export type Hh69AdminTab = (typeof hh69AdminViews)[number]["key"];

/** The four tabs of one project, each opening its first view. */
export const hh69AdminTabs: readonly { key: string; label: string; views: readonly Hh69AdminTab[] }[] = [
  { key: "overview", label: "ภาพรวม", views: ["overview", "credits"] },
  { key: "people", label: "กลุ่มและผู้เรียน", views: ["rounds", "bookings", "waits"] },
  { key: "sessions", label: "คาบเรียน", views: ["sessions"] },
  { key: "settings", label: "ตั้งค่า", views: ["settings"] },
];

/** The tab a view sits under. */
export function hh69AdminTabOf(view: Hh69AdminTab) {
  return hh69AdminTabs.find((tab) => tab.views.includes(view)) ?? hh69AdminTabs[0];
}

/**
 * View of a project page from `?tab=`. Links from before keep working: "cohort" (the old settings
 * tab) and "pdpa" (now a section of ตั้งค่า) open ตั้งค่า, "people" opens its first view.
 */
export function parseHh69AdminTab(value: string | null | undefined): Hh69AdminTab {
  if (value === "cohort" || value === "pdpa") return "settings";
  if (value === "people") return "rounds";
  return hh69AdminViews.some((view) => view.key === value) ? (value as Hh69AdminTab) : "overview";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isHh69Id(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export type Hh69AdminQuery = {
  bypass?: boolean;
  /** Booking whose "ยกเลิก" reason form is open on the ผู้สมัคร tab. */
  cancel?: string | null;
  cancelled?: boolean;
  /** ผู้สมัคร tab: only people who have not signed up as members. */
  noMember?: boolean;
  /** Project (cohort id): its page /admin/enroll/<id>. Without it, the project list. */
  cohort?: string | null;
  hash?: string;
  /** The "สร้างโครงการ" page /admin/enroll/new. */
  newCohort?: boolean;
  q?: string;
  round?: string | null;
  status?: string;
  tab?: Hh69AdminTab;
};

/** Path of the project list, the new-project page or one project, with its tab and filters. */
export function hh69AdminHref(query: Hh69AdminQuery = {}) {
  const params = new URLSearchParams();
  const path = query.cohort ? `${HH69_ADMIN_PATH}/${query.cohort}` : query.newCohort ? `${HH69_ADMIN_PATH}/new` : HH69_ADMIN_PATH;
  if (query.cohort && query.tab && query.tab !== "overview") params.set("tab", query.tab);
  if (query.q) params.set("q", query.q);
  if (query.round) params.set("round", query.round);
  if (query.cancelled) params.set("cancelled", "1");
  if (query.noMember) params.set("nomember", "1");
  if (query.cancel) params.set("cancel", query.cancel);
  if (query.bypass) params.set("bypass", "admin");
  if (query.status) params.set("status", query.status);
  const search = params.toString();
  return `${path}${search ? `?${search}` : ""}${query.hash ? `#${query.hash}` : ""}`;
}

/** Public sign-up link of one cohort: https://…/enroll/<slug>. */
export function hh69PublicUrl(origin: string, slug: string) {
  return `${origin.replace(/\/$/, "")}${hh69CohortPath(slug)}`;
}

// ---------- link names (slug) ----------

export const HH69_SLUG_MIN = 3;
export const HH69_SLUG_MAX = 60;
/** Same rule as the database check: lowercase a–z, 0–9, single hyphens between words. */
export const HH69_SLUG_PATTERN = "[a-z0-9]+(-[a-z0-9]+)*";
const SLUG = new RegExp(`^${HH69_SLUG_PATTERN}$`);

/** What staff typed → a link name: lower case, spaces and underscores become hyphens. */
export function hh69NormalizeSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Status key when a link name cannot be used, or null. */
export function hh69SlugProblem(slug: string) {
  if (!slug) return "cohort-slug-missing";
  if (slug.length < HH69_SLUG_MIN || slug.length > HH69_SLUG_MAX || !SLUG.test(slug)) return "cohort-slug-invalid";
  return null;
}

// ---------- ทำสำเนาโครงการ ----------

/** What a copy is for: a test project (tried through its own link) or a new project such as next year's. */
export type Hh69CopyKind = "copy" | "test";

const COPY_SLUG_TAIL = /-(?:copy|test)(?:-\d+)?$/;
const COPY_TITLE_TAIL = / \((?:ทดสอบ|สำเนา)\)$/;
const HH69_TITLE_MAX = 200;

/**
 * Name and link name offered for a copy of `cohort`: "<name> (ทดสอบ)" and "<link>-test" (or
 * "(สำเนา)" / "-copy"), numbered "-test-2", "-test-3"… until the link name is free. A copy of a copy
 * does not pile up suffixes.
 */
export function hh69CopySuggestion(cohort: Pick<Hh69Cohort, "slug" | "title">, takenSlugs: Iterable<string>, kind: Hh69CopyKind) {
  const taken = new Set(takenSlugs);
  const base = cohort.slug.replace(COPY_SLUG_TAIL, "") || cohort.slug;
  let slug = "";
  for (let n = 1; !slug || taken.has(slug); n += 1) {
    const tail = n === 1 ? `-${kind}` : `-${kind}-${n}`;
    slug = `${base.slice(0, HH69_SLUG_MAX - tail.length).replace(/-+$/, "")}${tail}`;
  }
  const label = kind === "test" ? "ทดสอบ" : "สำเนา";
  const name = cohort.title.replace(COPY_TITLE_TAIL, "").trim();
  return { slug, title: `${name.slice(0, HH69_TITLE_MAX - label.length - 3).trim()} (${label})` };
}

/** HH69_ADMIN_PATH, optionally one segment (a project id or "new"), then an optional query / hash without backslashes. */
const RETURN_PATH = /^\/admin\/enroll(\/[A-Za-z0-9-]{1,40})?([?#][^\\]*)?$/;

/** Hidden "returnTo" of an admin form: only the list, /new or one project page (with query / hash). */
export function hh69SafeReturnTo(value: FormDataEntryValue | string | null | undefined) {
  const text = typeof value === "string" ? value : "";
  return RETURN_PATH.test(text) ? text : HH69_ADMIN_PATH;
}

/** Sets (replaces) `status` on an admin path, keeping its other params and hash. */
export function hh69WithStatus(path: string, status: string) {
  const [beforeHash, hash] = path.split("#", 2);
  const [pathname, search = ""] = beforeHash.split("?", 2);
  const params = new URLSearchParams(search);
  params.set("status", status);
  return `${pathname}?${params.toString()}${hash ? `#${hash}` : ""}`;
}

// ---------- Bangkok time (UTC+7 all year, no daylight saving) ----------

export const HH69_BANGKOK_OFFSET = "+07:00";
const OFFSET_MS = 7 * 3_600_000;

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

function toMs(value: string | number | Date | null | undefined) {
  if (value === null || value === undefined || value === "") return null;
  const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** Wall-clock parts in Bangkok. */
function bangkokParts(value: string | number | Date | null | undefined) {
  const ms = toMs(value);
  if (ms === null) return null;
  const d = new Date(ms + OFFSET_MS);
  return {
    day: pad(d.getUTCDate()),
    hour: pad(d.getUTCHours()),
    milli: pad(d.getUTCMilliseconds(), 3),
    minute: pad(d.getUTCMinutes()),
    month: pad(d.getUTCMonth() + 1),
    second: pad(d.getUTCSeconds()),
    year: String(d.getUTCFullYear()),
  };
}

/** Instant → `<input type="datetime-local">` value in Bangkok wall time ("2026-12-01T09:00"), "" when empty. */
export function hh69ToDatetimeLocal(value: string | null | undefined) {
  const p = bangkokParts(value);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` : "";
}

/** Instant → "2026-12-01T09:00:00+07:00" (what the admin forms save). */
export function hh69ToBangkokIso(value: string | number | Date | null | undefined) {
  const p = bangkokParts(value);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${HH69_BANGKOK_OFFSET}` : null;
}

/**
 * `<input type="datetime-local">` value typed as Bangkok wall time → "2026-12-01T09:00:00+07:00".
 * Empty → null; anything that is not a real calendar date and time → undefined (invalid).
 */
export function hh69FromDatetimeLocal(value: string | null | undefined): string | null | undefined {
  const text = (value ?? "").trim();
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (!match) return undefined;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? "00"}${HH69_BANGKOK_OFFSET}`;
  // Round trip rejects 2026-02-30 or 25:00, which Date would roll over silently.
  return hh69ToBangkokIso(iso) === iso ? iso : undefined;
}

/** A date input ("2026-12-12") and a time input ("08:00") in Bangkok → "+07:00" ISO, or undefined. */
export function hh69FromDateAndTime(date: string | null | undefined, time: string | null | undefined) {
  if (!date || !time) return undefined;
  const result = hh69FromDatetimeLocal(`${date.trim()}T${time.trim()}`);
  return result ?? undefined;
}

/** Bangkok calendar date "2026-12-12" (for `<input type="date">`). */
export function hh69BangkokDate(value: string | null | undefined) {
  const p = bangkokParts(value);
  return p ? `${p.year}-${p.month}-${p.day}` : "";
}

/** Bangkok clock "08:00" (or "08:00:03" with seconds). */
export function hh69BangkokClock(value: string | null | undefined, { seconds = false } = {}) {
  const p = bangkokParts(value);
  if (!p) return "";
  return seconds ? `${p.hour}:${p.minute}:${p.second}` : `${p.hour}:${p.minute}`;
}

/** Sortable Bangkok timestamp with milliseconds for exports: "2026-12-01 09:00:00.123". */
export function hh69BangkokStamp(value: string | null | undefined) {
  const p = bangkokParts(value);
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}.${p.milli}` : "";
}

/** A class group by its weekly slot: "ทุกวันจันทร์และวันพฤหัสบดี 16:30–17:30 น. (เริ่ม 5 ม.ค. 70)". */
export function hh69AdminRoundLabel(round: Pick<Hh69Round, "ends_at" | "starts_at" | "weekdays">) {
  const time = `${hh69BangkokClock(round.starts_at)}–${hh69BangkokClock(round.ends_at)} น.`;
  return `${hh69RoundEvery(round)} ${time} (เริ่ม ${hh69SessionDate(seriesDate(round.starts_at), { year: true })})`;
}

/**
 * "เรียน 10 ครั้ง · งดเรียน 2 วัน", for the cohort summary line. How many times a week belongs to
 * each class group (once, or twice such as Monday and Thursday), so it is not part of it.
 */
export function hh69ScheduleLabel(schedule: Hh69Schedule) {
  const skips = schedule.skip_dates.length ? ` · งดเรียน ${schedule.skip_dates.length} วัน` : "";
  return `เรียน ${schedule.session_count} ครั้ง${skips}`;
}

/** Milliseconds now; kept out of component bodies so render stays pure for the linter. */
export function hh69Now() {
  return Date.now();
}

// ---------- cohort state ----------

export const hh69ModeLabels: Record<Hh69RegMode, string> = {
  auto: "อัตโนมัติตามเวลา",
  closed: "ปิด (ไม่รับสมัคร)",
  open: "เปิด (รับสมัครทันที)",
};

export type Hh69AdminCohortPhase = { key: "draft" | "open" | "scheduled" | "closed" | "ended"; label: string; tone: StatusTone };

/** What the public sees right now, for the status pill (the database decides for real). */
export function hh69AdminCohortPhase(
  cohort: Pick<Hh69Cohort, "close_at" | "is_published" | "mode" | "open_at">,
  now: number,
): Hh69AdminCohortPhase {
  if (!cohort.is_published) return { key: "draft", label: "ยังไม่เผยแพร่", tone: "neutral" };
  if (cohort.mode === "open") return { key: "open", label: "เปิดรับสมัคร", tone: "info" };
  if (cohort.mode === "closed") return { key: "closed", label: "ปิดรับสมัคร", tone: "neutral" };
  const openAt = toMs(cohort.open_at);
  const closeAt = toMs(cohort.close_at);
  if (openAt !== null && now < openAt) return { key: "scheduled", label: "รอเปิดรับ", tone: "warning" };
  if (closeAt !== null && now >= closeAt) return { key: "ended", label: "ปิดรับแล้ว", tone: "neutral" };
  return { key: "open", label: "เปิดรับสมัคร", tone: "info" };
}

// ---------- KPIs, seat bars, filters ----------

export type Hh69Kpis = {
  /** Seats taken (sum of rounds.booked, kept by the database). */
  booked: number;
  /** Seats of every round. */
  capacity: number;
  /** Free seats in rounds that are still open. */
  remaining: number;
  /** Different employee codes among active bookings. */
  applicants: number;
  fullRounds: number;
  rounds: number;
};

export function hh69Kpis(
  rounds: Pick<Hh69Round, "booked" | "capacity" | "is_open">[],
  bookings: Pick<Hh69Booking, "cancelled_at" | "emp_id">[],
): Hh69Kpis {
  const applicants = new Set(bookings.filter((row) => !row.cancelled_at).map((row) => row.emp_id.trim().toUpperCase()));
  return {
    applicants: applicants.size,
    booked: rounds.reduce((sum, round) => sum + round.booked, 0),
    capacity: rounds.reduce((sum, round) => sum + round.capacity, 0),
    fullRounds: rounds.filter((round) => round.booked >= round.capacity).length,
    remaining: rounds.filter((round) => round.is_open).reduce((sum, round) => sum + Math.max(round.capacity - round.booked, 0), 0),
    rounds: rounds.length,
  };
}

/** Width of a seat bar, 0–100. */
export function hh69SeatPercent(round: Pick<Hh69Round, "booked" | "capacity">) {
  if (round.capacity <= 0) return 0;
  return Math.min(100, Math.round((round.booked / round.capacity) * 100));
}

export type Hh69BookingFilter = { noMember?: boolean; q: string; roundId: string | null; showCancelled: boolean };

/** Search by name / nickname / employee code / phone / ref, one round, active only unless asked. */
export function hh69FilterBookings<T extends Pick<Hh69Booking, "cancelled_at" | "emp_id" | "first_name" | "last_name" | "nickname" | "phone" | "ref" | "round_id"> & { id?: string }>(
  bookings: T[],
  filter: Hh69BookingFilter,
  /** Applications of people who are (or asked to be) members; needed for "ยังไม่สมัครสมาชิก". */
  memberBookings?: { has: (id: string) => boolean },
): T[] {
  const q = filter.q.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  return bookings.filter((row) => {
    if (!filter.showCancelled && row.cancelled_at) return false;
    if (filter.roundId && row.round_id !== filter.roundId) return false;
    if (filter.noMember && (row.cancelled_at || (row.id && memberBookings?.has(row.id)))) return false;
    if (!q) return true;
    const text = [row.first_name, row.last_name, `${row.first_name} ${row.last_name}`, row.nickname ?? "", row.emp_id, row.ref]
      .join(" ")
      .toLowerCase();
    if (text.includes(q)) return true;
    return qDigits.length >= 3 && qDigits.length === q.replace(/[\s-]/g, "").length && row.phone.replace(/\D/g, "").includes(qDigits);
  });
}

/** "สมชาย ใจดี (ชาย)". */
export function hh69ApplicantName(row: Pick<Hh69Booking, "first_name" | "last_name" | "nickname">) {
  const name = `${row.first_name} ${row.last_name}`.trim();
  const nickname = realNickname(row.nickname);
  return nickname ? `${name} (${nickname})` : name;
}

// ---------- class groups (rounds) ----------

export type Hh69RoundInsert = Pick<Hh69Round, "capacity" | "coach" | "cohort_id" | "ends_at" | "is_open" | "location" | "starts_at"> & { weekdays: number[] };

export const HH69_MIN_CAPACITY = 1;
export const HH69_MAX_CAPACITY = 60;

/** Banner text when seats would go below the people already booked (database check booked <= capacity). */
export function hh69CapacityMessage(booked: number) {
  return `มีผู้สมัครแล้ว ${booked} คน ตั้งต่ำกว่านี้ไม่ได้`;
}

/** Class groups and seats of one project, for its card on the project list. */
export type Hh69ProjectTotals = { booked: number; capacity: number; openRounds: number; rounds: number };

/** Sums the groups of every project (rounds.booked counts confirmed seats only). */
export function hh69ProjectTotals(rounds: Pick<Hh69Round, "booked" | "capacity" | "cohort_id" | "is_open">[]) {
  const totals = new Map<string, Hh69ProjectTotals>();
  for (const round of rounds) {
    const item = totals.get(round.cohort_id) ?? { booked: 0, capacity: 0, openRounds: 0, rounds: 0 };
    item.booked += round.booked;
    item.capacity += round.capacity;
    item.openRounds += round.is_open ? 1 : 0;
    item.rounds += 1;
    totals.set(round.cohort_id, item);
  }
  return totals;
}

/** Status key for a capacity below the seats taken, or null when it fits. */
export function hh69CapacityStatus(capacity: number, booked: number) {
  return capacity < booked ? `capacity-below:${booked}` : null;
}

// ---------- database errors ----------

/**
 * The hh69 schema is not exposed to the API or a migration has not run (42703 / PGRST204: a column
 * such as schedule_mode from 20261203110000 is not there yet).
 */
const SCHEMA_MISSING_CODES = new Set(["PGRST106", "42P01", "PGRST205", "PGRST202", "3F000", "42703", "PGRST204"]);

export function hh69SchemaMissing(error: { code?: string | null } | null | undefined) {
  return Boolean(error?.code && SCHEMA_MISSING_CODES.has(error.code));
}

// ---------- terms preview (tiny, safe Markdown subset rendered as React text) ----------

export type Hh69TermsBlock =
  | { kind: "heading"; level: 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { items: string[]; kind: "list"; ordered: boolean };

/** "# / ## heading", "- item" / "1. item" lists, blank line = new paragraph. */
export function hh69ParseTerms(markdown: string): Hh69TermsBlock[] {
  const blocks: Hh69TermsBlock[] = [];
  let paragraph: string[] = [];
  let list: { items: string[]; kind: "list"; ordered: boolean } | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
    if (list) blocks.push(list);
    paragraph = [];
    list = null;
  };
  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length === 1 ? 2 : 3, text: heading[2] });
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      const ordered = Boolean(numbered);
      if (paragraph.length || (list && list.ordered !== ordered)) flush();
      list ??= { items: [], kind: "list", ordered };
      list.items.push(item[1]);
      continue;
    }
    if (list) flush();
    paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Splits "**bold**" runs out of a line. */
export function hh69InlineParts(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((part) => (part.startsWith("**") && part.endsWith("**") && part.length > 4 ? { bold: true, text: part.slice(2, -2) } : { bold: false, text: part }));
}

/** Line endings as the browser sends a textarea (CRLF) must not count as a change of the terms. */
export function hh69NormalizeTerms(value: string) {
  return value.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").trim();
}

// ---------- status banner ----------

const statusMessages: Record<string, string> = {
  "anonymize-failed": "ลบข้อมูลส่วนบุคคลไม่สำเร็จ",
  "anonymize-mismatch": "ชื่อโครงการที่พิมพ์ไม่ตรง ยังไม่ได้ลบข้อมูล",
  "booking-cancelled": "ยกเลิกการจองแล้ว ที่นั่งว่างกลับมาให้คนอื่นจองได้",
  "booking-already-in-group": "ย้ายไม่ได้ ผู้เรียนคนนี้อยู่ในกลุ่มปลายทางแล้ว",
  "booking-forbidden": "บัญชีนี้ไม่มีสิทธิ์จัดการรับสมัครเรียน",
  "booking-group-full": "กลุ่มนั้นเพิ่งเต็ม เลือกกลุ่มอื่นหรือสลับกับผู้เรียนในกลุ่มนั้นแทน",
  "booking-moved": "ย้ายกลุ่มแล้ว คาบที่ยังไม่ถึงเปลี่ยนตามกลุ่มใหม่ คาบที่เรียนไปแล้วยังอยู่ครบ",
  "booking-not-active": "การสมัครนี้ถูกยกเลิกไปแล้ว ย้ายกลุ่มไม่ได้",
  "booking-same-group": "ผู้เรียนอยู่ในกลุ่มนี้อยู่แล้ว",
  "booking-swap-gone": "ผู้เรียนที่เลือกสลับด้วยย้ายหรือยกเลิกไปแล้ว เลือกใหม่อีกครั้ง",
  "booking-swapped": "สลับกลุ่มแล้ว คาบที่ยังไม่ถึงของทั้งสองคนเปลี่ยนตามกลุ่มใหม่",
  "booking-moved-untold": "ย้ายกลุ่มแล้ว แต่ส่งแจ้งเตือนไม่สำเร็จ เจ้าหน้าที่ต้องแจ้งผู้เรียนในทั้งสองกลุ่มเอง",
  "booking-swapped-untold": "สลับกลุ่มแล้ว แต่ส่งแจ้งเตือนไม่สำเร็จ เจ้าหน้าที่ต้องแจ้งผู้เรียนในทั้งสองกลุ่มเอง",
  "booking-not-found": "ไม่พบการจองนี้ หรือถูกยกเลิกไปแล้ว",
  "bypass-readonly": "โหมดทดลองบันทึกจริงไม่ได้",
  "cancel-failed": "ยกเลิกการจองไม่สำเร็จ",
  "cancel-reason-missing": "กรุณาระบุเหตุผลที่ยกเลิก",
  "cohort-created": "สร้างโครงการแล้ว ต่อไปเพิ่มกลุ่มเรียนด้านล่าง แล้วเปิด \"เผยแพร่\" ที่แท็บตั้งค่าเมื่อพร้อมรับสมัคร",
  "cohort-created-published": "สร้างโครงการและเผยแพร่แล้ว ต่อไปเพิ่มกลุ่มเรียนด้านล่าง",
  "cohort-delete-failed": "ลบโครงการไม่สำเร็จ",
  "cohort-deleted": "ลบโครงการแล้ว",
  "cohort-duplicate-failed": "ทำสำเนาโครงการไม่สำเร็จ",
  "cohort-duplicated": "ทำสำเนาโครงการแล้ว ยังไม่เผยแพร่ ตรวจช่วงเปิดรับ วันงดเรียน และกลุ่มเรียน แล้วเปิด \"เผยแพร่\" ที่แท็บตั้งค่าเมื่อพร้อม",
  "cohort-duplicated-test":
    "สร้างโครงการทดสอบแล้ว และเผยแพร่ไว้ให้ลองสมัครผ่านลิงก์ของโครงการนี้ได้ทันที ลิงก์หลัก /enroll จะไม่พาคนมาที่นี่ ทดสอบเสร็จแล้วลบได้ทั้งโครงการพร้อมการสมัครทดสอบที่แท็บตั้งค่า",
  "cohort-first-date-invalid": "วันเรียนครั้งแรกไม่ถูกต้อง เลือกจากปฏิทินใหม่",
  "cohort-has-bookings": "ลบโครงการนี้ไม่ได้ เพราะมีประวัติการสมัครอยู่ (รวมที่ยกเลิกแล้ว) ให้ปิดรับสมัครหรือเลิกเผยแพร่แทน",
  "cohort-max-invalid": "จำนวนกลุ่มเรียนที่สมัครได้ต่อคนต้องเป็น 1–5",
  "cohort-mode-invalid": "เลือกวิธีเปิดรับสมัครให้ถูกต้อง",
  "cohort-not-found": "ไม่พบโครงการนี้",
  "cohort-page-title-missing": "กรุณากรอกชื่อหน้าสมัคร",
  "cohort-save-failed": "บันทึกโครงการไม่สำเร็จ",
  "cohort-saved": "บันทึกการตั้งค่าแล้ว มีผลทันที",
  "cohort-sessions-invalid": `จำนวนครั้งที่เรียนต้องเป็น 1–${HH69_MAX_SESSION_COUNT} ครั้ง`,
  "cohort-skip-invalid": "วันงดเรียนไม่ถูกต้อง เลือกจากปฏิทินใหม่",
  "cohort-skip-too-many": `ใส่วันงดเรียนได้ไม่เกิน ${HH69_MAX_SKIP_DATES} วัน`,
  "cohort-slug-invalid": `ชื่อลิงก์ใช้ได้เฉพาะ a–z ตัวเล็ก 0–9 และขีด (-) ยาว ${HH69_SLUG_MIN}–${HH69_SLUG_MAX} ตัว เช่น half-half-70`,
  "cohort-slug-missing": "กรุณาตั้งชื่อลิงก์ของโครงการ เช่น half-half-70",
  "cohort-slug-taken": "ชื่อลิงก์นี้มีโครงการอื่นใช้แล้ว ตั้งชื่อใหม่",
  "cohort-time-invalid": "วันเวลาเปิด/ปิดรับไม่ถูกต้อง",
  "cohort-title-missing": "กรุณากรอกชื่อโครงการ",
  "cohort-url-invalid": "ลิงก์ค้นหาหมายเลขสมาชิกต้องขึ้นต้นด้วย https://",
  "cohort-window-invalid": "เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ",
  forbidden: "บัญชีนี้ไม่มีสิทธิ์จัดการรับสมัครเรียน",
  "move-failed": "ย้ายกลุ่มไม่สำเร็จ ลองอีกครั้ง",
  "move-missing": "เลือกกลุ่มหรือผู้เรียนที่จะสลับด้วยก่อน",
  "schedule-not-synced": "บันทึกแล้ว แต่ตารางคาบเรียนยังไม่ปรับตาม กด \"อัปเดตตารางเรียน\" ที่แท็บคาบเรียน",
  "hh69-schema-missing": "ฐานข้อมูลรับสมัครเรียนยังไม่พร้อม ข้อมูลยังไม่ถูกบันทึก",
  "round-capacity-invalid": `จำนวนที่นั่งต้องเป็น ${HH69_MIN_CAPACITY}–${HH69_MAX_CAPACITY} คน`,
  "round-closed": "ปิดรับกลุ่มนี้แล้ว คนที่สมัครไว้ยังอยู่ครบ",
  "round-created": "เพิ่มกลุ่มเรียนแล้ว ระบบสร้างคาบเรียนของกลุ่มนี้ให้แล้ว",
  "round-deleted": "ลบกลุ่มเรียนแล้ว",
  "round-has-bookings": "ลบกลุ่มนี้ไม่ได้ เพราะมีประวัติการสมัครอยู่ (รวมที่ยกเลิกแล้ว) ให้ปิดรับกลุ่มนี้แทน",
  "round-missing": "กรุณาเลือกวันเรียนครั้งแรก เวลาเริ่ม เวลาเลิก ใส่ผู้สอน และจำนวนที่นั่งให้ครบ",
  "round-not-found": "ไม่พบกลุ่มเรียนนี้",
  "round-opened": "เปิดรับกลุ่มนี้แล้ว",
  "round-save-failed": "บันทึกกลุ่มเรียนไม่สำเร็จ",
  "round-saved": "บันทึกกลุ่มเรียนแล้ว คาบที่ยังไม่ถึงปรับตามให้แล้ว",
  "round-time-invalid": "เวลาเลิกต้องอยู่หลังเวลาเริ่ม",
  "text-corrupted": "ข้อความภาษาไทยเสียหาย (แสดงเป็น ???) กรุณาพิมพ์ใหม่ก่อนบันทึก",
};

const successKeys = new Set([
  "booking-moved",
  "booking-swapped",
  "booking-cancelled",
  "cohort-created",
  "cohort-created-published",
  "cohort-deleted",
  "cohort-deleted-test",
  "cohort-duplicated",
  "cohort-duplicated-test",
  "cohort-saved",
  "round-closed",
  "round-created",
  "round-deleted",
  "round-opened",
  "round-saved",
  "anonymized",
  "cohort-saved-terms",
]);
const warningKeys = new Set(["booking-moved-untold", "booking-swapped-untold", "bypass-readonly", "schedule-not-synced"]);

/** End of the banner after a move: who the app told, and how many staff must tell themselves. */
function groupChangeTold(told: number, total: number) {
  if (total <= 0) return "";
  if (told >= total) return `แจ้งเตือนในแอปแล้วทั้ง ${total} คนที่เกี่ยวข้อง`;
  const rest = `${total - told} คน`;
  return told > 0
    ? `แจ้งเตือนในแอปแล้ว ${told} จาก ${total} คนที่เกี่ยวข้อง อีก ${rest}ยังไม่ได้จับคู่กับบัญชีสมาชิก เจ้าหน้าที่ต้องแจ้งเอง`
    : `คนที่เกี่ยวข้อง ${rest}ยังไม่ได้จับคู่กับบัญชีสมาชิก เจ้าหน้าที่ต้องแจ้งเอง`;
}

/** Thai text for a `?status=` key (with "key:value" forms), or null for unknown keys. */
export function hh69AdminStatusText(status: string, shared: Record<string, string> = {}) {
  if (statusMessages[status]) return statusMessages[status];
  if (shared[status]) return shared[status];
  const notice = hh69NoticeStatusText(status);
  if (notice) return notice;
  const [key, ...rest] = status.split(":");
  const value = rest.join(":");
  const count = Number(value);
  switch (key) {
    case "booking-moved":
    case "booking-swapped": {
      const [, told, total] = /^(\d+)\/(\d+)$/.exec(value) ?? [];
      return total ? `${statusMessages[key]} ${groupChangeTold(Number(told), Number(total))}`.trim() : null;
    }
    case "capacity-below":
      return Number.isInteger(count) ? hh69CapacityMessage(count) : null;
    case "anonymized":
      return Number.isInteger(count) ? `ลบข้อมูลส่วนบุคคลของโครงการนี้แล้ว ${count} รายการ (เหลือเลขที่การจองและจำนวนที่นั่งไว้)` : null;
    case "cohort-deleted-test":
      return Number.isInteger(count) ? `ลบโครงการทดสอบแล้ว พร้อมการสมัครทดสอบ ${count} รายการ` : null;
    case "cohort-saved-terms":
      return Number.isInteger(count) ? `บันทึกการตั้งค่าแล้ว ข้อกำหนดเป็นฉบับที่ ${count} คนที่กำลังกรอกอยู่ต้องกดรับทราบใหม่` : null;
    default:
      return null;
  }
}

export function hh69AdminStatusTone(status: string): "success" | "warning" | "error" {
  const noticeTone = hh69NoticeStatusTone(status);
  if (noticeTone) return noticeTone;
  const [key, value = ""] = status.split(":");
  // Someone still has to be told by staff: amber stays on screen, green fades out by itself.
  const [told, total] = value.split("/").map(Number);
  if ((key === "booking-moved" || key === "booking-swapped") && told < total) return "warning";
  if (successKeys.has(key)) return "success";
  if (warningKeys.has(key)) return "warning";
  return "error";
}
