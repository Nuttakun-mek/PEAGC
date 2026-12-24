/**
 * ไฟล์รายงานการเข้าเรียนของโครงการ: two CSV files of one project, built here (pure) and served by
 * /admin/enroll/report.
 *   - "รายคน": one row per active learner, one column per class of their group in order (ครั้งที่ 1…),
 *     make-up and extra classes after, then totals (มา, สาย, ขาด, คืนสิทธิ์, เหลือ).
 *   - "รายคาบ": one row per class with its numbers.
 */

import { hh69AdminRoundLabel, hh69BangkokClock, hh69BangkokDate } from "./admin";
import { hh69ExportPhone } from "./admin-export";
import { realNickname } from "./nickname";
import { hh69OrderRounds } from "./series";
import type { Hh69Booking, Hh69Round } from "./types";

export type Hh69ReportKind = "attendance" | "classes";

export type Hh69ReportSeat = {
  booking_id: string;
  makeup_granted_at: string | null;
  status: "absent" | "attended" | "booked" | "cancelled" | "late";
};

export type Hh69ReportSession = {
  cancel_reason: string | null;
  coach_name: string | null;
  ends_at: string;
  id: string;
  is_extra: boolean;
  kind: "makeup" | "regular";
  location: string | null;
  round_id: string | null;
  seats: Hh69ReportSeat[];
  session_index: number | null;
  starts_at: string;
  status: "cancelled" | "scheduled";
};

/** What hh69.booking_credits gives the totals. */
export type Hh69ReportCredit = { makeup_granted: number; remaining: number };

type Round = Pick<Hh69Round, "coach" | "ends_at" | "id" | "location" | "starts_at" | "weekdays">;
type Learner = Pick<Hh69Booking, "anonymized_at" | "cancelled_at" | "emp_id" | "first_name" | "id" | "last_name" | "nickname" | "phone" | "round_id">;

export const HH69_REPORT_WORDS = {
  absent: "ขาด",
  attended: "มา",
  cancelled: "ยกเลิก",
  late: "สาย",
  notYet: "ยังไม่ถึง",
  unmarked: "รอเช็กชื่อ",
} as const;

/** One seat in words: มา / สาย / ขาด / ยกเลิก / ยังไม่ถึง (and รอเช็กชื่อ once the class has started). */
export function hh69SeatWord(seat: Pick<Hh69ReportSeat, "makeup_granted_at" | "status">, startsAt: string, nowMs: number) {
  switch (seat.status) {
    case "attended":
      return HH69_REPORT_WORDS.attended;
    case "late":
      return HH69_REPORT_WORDS.late;
    case "absent":
      return seat.makeup_granted_at ? `${HH69_REPORT_WORDS.absent} (คืนสิทธิ์)` : HH69_REPORT_WORDS.absent;
    case "cancelled":
      return HH69_REPORT_WORDS.cancelled;
    default:
      return Date.parse(startsAt) > nowMs ? HH69_REPORT_WORDS.notYet : HH69_REPORT_WORDS.unmarked;
  }
}

/** "2027-01-05 17:00" in Bangkok time. */
function stamp(at: string) {
  return `${hh69BangkokDate(at)} ${hh69BangkokClock(at)}`;
}

function groupName(round: Round | undefined) {
  return round ? `${hh69AdminRoundLabel(round)} · ${round.coach}` : "";
}

/** A regular class of a group, counted as one of the course: it gets its own column. */
function isCourseClass(session: Pick<Hh69ReportSession, "is_extra" | "kind" | "session_index">) {
  return session.kind === "regular" && !session.is_extra && session.session_index !== null;
}

function otherClassName(session: Pick<Hh69ReportSession, "is_extra" | "kind" | "session_index">) {
  if (session.is_extra) return "คาบเพิ่ม";
  if (session.kind === "makeup") return "คาบชดเชย";
  return `ครั้งที่ ${session.session_index}`;
}

/**
 * Rows of "รายคน". `sessionCount` is the project's number of classes; a class numbered beyond it still
 * gets a column. Learners in group order, then by name; cancelled and anonymised learners are left out.
 */
export function hh69AttendanceReport(input: {
  bookings: readonly Learner[];
  credits: ReadonlyMap<string, Hh69ReportCredit>;
  /** member number of each booking linked to a member */
  memberCodes: ReadonlyMap<string, string | null>;
  nowMs: number;
  rounds: readonly Round[];
  sessionCount: number;
  sessions: readonly Hh69ReportSession[];
}) {
  const order = new Map(hh69OrderRounds(input.rounds).map((round, index) => [round.id, index]));
  const roundById = new Map(input.rounds.map((round) => [round.id, round]));
  const learners = input.bookings
    .filter((row) => !row.cancelled_at && !row.anonymized_at)
    .sort(
      (a, b) =>
        (order.get(a.round_id) ?? 9999) - (order.get(b.round_id) ?? 9999) ||
        `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "th") ||
        a.id.localeCompare(b.id),
    );

  type Place = { seat: Hh69ReportSeat; session: Hh69ReportSession };
  const placesOf = new Map<string, Place[]>();
  const sessions = [...input.sessions].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id));
  for (const session of sessions) {
    for (const seat of session.seats) placesOf.set(seat.booking_id, [...(placesOf.get(seat.booking_id) ?? []), { seat, session }]);
  }

  let columns = Math.max(0, input.sessionCount);
  for (const session of sessions) if (isCourseClass(session)) columns = Math.max(columns, session.session_index ?? 0);

  const built = learners.map((row) => {
    const places = placesOf.get(row.id) ?? [];
    // ครั้งที่ n: the place in the n-th class; one still held wins over a cancelled one (e.g. moved to another group's class).
    const byIndex = new Map<number, Place>();
    const others: Place[] = [];
    for (const place of places) {
      if (!isCourseClass(place.session)) {
        others.push(place);
        continue;
      }
      const index = place.session.session_index as number;
      const known = byIndex.get(index);
      if (!known) byIndex.set(index, place);
      else if (known.seat.status === "cancelled" && place.seat.status !== "cancelled") byIndex.set(index, place);
      else if (place.seat.status !== "cancelled") others.push(place);
    }
    const cells = Array.from({ length: columns }, (_, i) => {
      const place = byIndex.get(i + 1);
      return place ? hh69SeatWord(place.seat, place.session.starts_at, input.nowMs) : "";
    });
    const extra = others.map((place) => `${otherClassName(place.session)} ${stamp(place.session.starts_at)}: ${hh69SeatWord(place.seat, place.session.starts_at, input.nowMs)}`);
    const counted = [...byIndex.values(), ...others];
    const tally = (status: Hh69ReportSeat["status"]) => counted.filter((place) => place.seat.status === status).length;
    const credit = input.credits.get(row.id);
    return {
      extra,
      head: [groupName(roundById.get(row.round_id)), `${row.first_name} ${row.last_name}`.trim(), realNickname(row.nickname) ?? "", row.emp_id, input.memberCodes.get(row.id) ?? "", hh69ExportPhone(row.phone)],
      cells,
      totals: [tally("attended"), tally("late"), tally("absent"), credit?.makeup_granted ?? 0, credit?.remaining ?? ""],
    };
  });

  const extraColumns = Math.max(0, ...built.map((row) => row.extra.length));
  const header = [
    "กลุ่ม",
    "ชื่อ-นามสกุล",
    "ชื่อเล่น",
    "รหัสพนักงาน",
    "หมายเลขสมาชิก",
    "โทร",
    ...Array.from({ length: columns }, (_, i) => `ครั้งที่ ${i + 1}`),
    ...Array.from({ length: extraColumns }, (_, i) => `คาบชดเชย/เพิ่ม ${i + 1}`),
    "มา",
    "สาย",
    "ขาด",
    "คืนสิทธิ์",
    "เหลือ",
  ];
  const rows = built.map((row) => [...row.head, ...row.cells, ...row.extra, ...Array.from({ length: extraColumns - row.extra.length }, () => ""), ...row.totals]);
  return { header, rows };
}

/** Rows of "รายคาบ": every class of the project by time, its group, instructor, place and numbers. */
export function hh69ClassesReport(input: { nowMs: number; rounds: readonly Round[]; sessions: readonly Hh69ReportSession[] }) {
  const roundById = new Map(input.rounds.map((round) => [round.id, round]));
  const header = ["วันที่", "เวลา", "กลุ่ม", "คาบ", "ผู้สอน", "สถานที่", "สถานะ", "เหตุผลที่ยกเลิก", "จอง", "มา", "สาย", "ขาด"];
  const rows = [...input.sessions]
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id))
    .map((session) => {
      const round = session.round_id ? roundById.get(session.round_id) : undefined;
      const count = (status: Hh69ReportSeat["status"]) => session.seats.filter((seat) => seat.status === status).length;
      const status = session.status === "cancelled" ? "ยกเลิก" : Date.parse(session.starts_at) > input.nowMs ? "ยังไม่ถึง" : "สอนแล้ว";
      return [
        hh69BangkokDate(session.starts_at),
        `${hh69BangkokClock(session.starts_at)}-${hh69BangkokClock(session.ends_at)}`,
        round ? hh69AdminRoundLabel(round) : "",
        otherClassName(session),
        session.coach_name ?? round?.coach ?? "",
        session.location ?? round?.location ?? "",
        status,
        session.status === "cancelled" ? (session.cancel_reason ?? "") : "",
        session.seats.filter((seat) => seat.status !== "cancelled").length,
        count("attended"),
        count("late"),
        count("absent"),
      ];
    });
  return { header, rows };
}

/** "half-half-69-attendance-2026-12-23.csv": the project's link name, which file, the Bangkok date. */
export function hh69ReportFilename(slug: string, kind: Hh69ReportKind, nowMs: number) {
  const safe = slug.replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "project";
  return `${safe}-${kind}-${hh69BangkokDate(new Date(nowMs).toISOString())}.csv`;
}
