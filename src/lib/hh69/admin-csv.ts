/**
 * CSV export of one cohort (Excel friendly): UTF-8 BOM so Thai shows in Excel, CRLF
 * line endings, RFC 4180 quoting, and every cell that starts with = + - @ (or a tab / CR) gets a
 * leading apostrophe so a typed name can never run as a spreadsheet formula.
 */

import { hh69BangkokClock, hh69BangkokDate, hh69BangkokStamp } from "./admin";
import { HH69_DEFAULT_SESSION_COUNT, type Hh69Schedule, hh69RoundSessions, hh69WeekdayName } from "./series";
import type { Hh69Booking, Hh69Round } from "./types";

export const HH69_CSV_BOM = "\uFEFF";

export function hh69CsvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function hh69Csv(header: string[], rows: unknown[][]) {
  return `${HH69_CSV_BOM}${[header, ...rows].map((cells) => cells.map(hh69CsvCell).join(",")).join("\r\n")}\r\n`;
}

/** Stored digits → "081-234-5678" (mobile) or "02-123-4567" (Bangkok landline); anything else as stored. */
export function hh69CsvPhone(value: string | null | undefined) {
  const digits = (value ?? "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (/^0\d{8}$/.test(digits)) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  return value ?? "";
}

export const hh69CsvHeader = [
  "ลำดับการจอง",
  "เลขที่การจอง",
  "เวลาจอง",
  "เรียนครั้งแรก",
  "เวลาเรียน",
  "ผู้สอน",
  "สถานที่",
  "ชื่อ",
  "นามสกุล",
  "ชื่อเล่น",
  "รหัสพนักงาน",
  "หมายเลขสมาชิก",
  "เบอร์โทรศัพท์",
  "LINE ID",
  "สถานะ",
  "เวลายกเลิก",
  "เหตุผลที่ยกเลิก",
  "ข้อกำหนดฉบับที่",
  "เวลารับทราบข้อกำหนด",
  // Added with weekly courses; kept at the end so the columns above stay where they were.
  "เรียนทุก",
  "จำนวนครั้ง",
  "วันที่เรียนทุกครั้ง",
];

const DEFAULT_SCHEDULE: Hh69Schedule = { session_count: HH69_DEFAULT_SESSION_COUNT, skip_dates: [] };

type CsvBooking = Pick<
  Hh69Booking,
  | "anonymized_at"
  | "cancel_reason"
  | "cancelled_at"
  | "consented_at"
  | "created_at"
  | "emp_id"
  | "first_name"
  | "id"
  | "last_name"
  | "line_id"
  | "member_no"
  | "nickname"
  | "phone"
  | "ref"
  | "round_id"
  | "terms_version"
>;

/** Booking order (first come first served): time, then ref, then id. */
export function hh69SortBookings<T extends Pick<Hh69Booking, "created_at" | "id" | "ref">>(bookings: T[]) {
  return [...bookings].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.ref.localeCompare(b.ref) || a.id.localeCompare(b.id),
  );
}

export function hh69BookingStatusLabel(row: Pick<Hh69Booking, "anonymized_at" | "cancelled_at">) {
  const base = row.cancelled_at ? "ยกเลิกแล้ว" : "ยืนยันแล้ว";
  return row.anonymized_at ? `${base} (ลบข้อมูลส่วนบุคคลแล้ว)` : base;
}

/**
 * Rows of the export, in booking order. Personal fields of anonymised rows are left blank.
 * "เรียนครั้งแรก" is the group's first session; the weekday and every session date are at the end.
 */
export function hh69BookingCsvRows(
  rounds: Pick<Hh69Round, "coach" | "ends_at" | "id" | "location" | "starts_at">[],
  bookings: CsvBooking[],
  schedule: Hh69Schedule = DEFAULT_SCHEDULE,
) {
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const sessionsOf = new Map(rounds.map((round) => [round.id, hh69RoundSessions(round, schedule)]));
  return hh69SortBookings(bookings).map((row, index) => {
    const round = roundById.get(row.round_id);
    const sessions = sessionsOf.get(row.round_id) ?? [];
    const hidden = Boolean(row.anonymized_at);
    return [
      index + 1,
      row.ref,
      hh69BangkokStamp(row.created_at),
      round ? hh69BangkokDate(round.starts_at) : "",
      round ? `${hh69BangkokClock(round.starts_at)}-${hh69BangkokClock(round.ends_at)}` : "",
      round?.coach ?? "",
      round?.location ?? "",
      hidden ? "" : row.first_name,
      hidden ? "" : row.last_name,
      hidden ? "" : (row.nickname ?? ""),
      hidden ? "" : row.emp_id,
      hidden ? "" : (row.member_no ?? ""),
      hidden ? "" : hh69CsvPhone(row.phone),
      hidden ? "" : (row.line_id ?? ""),
      hh69BookingStatusLabel(row),
      hh69BangkokStamp(row.cancelled_at),
      row.cancel_reason ?? "",
      row.terms_version,
      hh69BangkokStamp(row.consented_at),
      round ? hh69WeekdayName(round.starts_at) : "",
      round ? sessions.length : "",
      sessions.map((session) => session.date).join(", "),
    ];
  });
}

export function hh69BookingsCsv(rounds: Parameters<typeof hh69BookingCsvRows>[0], bookings: CsvBooking[], schedule?: Hh69Schedule) {
  return hh69Csv(hh69CsvHeader, hh69BookingCsvRows(rounds, bookings, schedule));
}

/**
 * File names for a cohort export: the cohort title (unsafe filename characters removed) + the
 * Bangkok date, e.g. "รุ่นที่ 1 ธันวาคม 2569-2026-12-03.csv", and an ASCII fallback ("enroll-2026-12-03.csv").
 */
export function hh69CsvFilename(title: string, now: number) {
  const date = hh69BangkokDate(new Date(now).toISOString());
  const safe = title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return { ascii: `enroll-${date}.csv`, utf8: `${safe || "enroll"}-${date}.csv` };
}

/** Content-Disposition with the ASCII fallback and the UTF-8 (Thai) name that current browsers use. */
export function hh69ContentDisposition(names: { ascii: string; utf8: string }) {
  // RFC 5987: encodeURIComponent leaves ' ( ) * as they are, which are not allowed there.
  const encoded = encodeURIComponent(names.utf8).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${names.ascii}"; filename*=UTF-8''${encoded}`;
}
