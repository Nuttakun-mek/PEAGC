import type { StatusTone } from "@/lib/status";

import { hh69ApplicantName, hh69BangkokClock } from "./admin";
import { type Hh69ApplicantMember, hh69MemberState } from "./project-flow";
import { type Hh69Schedule, hh69BangkokDate, hh69BangkokWeekday, hh69RoundSessions, hh69RoundWeekdays, hh69SessionDate } from "./series";
import type { Hh69Booking, Hh69Round } from "./types";

/**
 * กระดานจัดคู่ (กลุ่มเรียน tab): every group of a project on one page. A row is the groups that start
 * on the same date and meet on the same weekdays, a column is a time of day, a cell is one group
 * (or several, when two instructors teach at the same time) with the names of its learners.
 */

export type BoardLearner = {
  /** classes they can still take: not used yet, plus those booked ahead; null when not known */
  credit: number | null;
  id: string;
  memberId: string | null;
  name: string;
  state: { label: string; tone: StatusTone } | null;
};

export type BoardGroup = {
  capacity: number;
  closed: boolean;
  coach: string;
  /** "จ. พฤ." */
  days: string;
  /** "21 ธ.ค. 69" */
  first: string;
  id: string;
  learners: BoardLearner[];
  /** classes still ahead; null when not known */
  left: number | null;
  /** next class: "จ. 21 ธ.ค. 69 · 17:00 น."; null when the course is over */
  next: string | null;
  place: string;
  /** "17:00–18:00" */
  time: string;
};

export type BoardRow = { cells: BoardGroup[][]; days: string; first: string; key: string };
export type PairBoard = { columns: string[]; rows: BoardRow[] };

const DAYS_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

const dated = (iso: string) => `${DAYS_SHORT[hh69BangkokWeekday(iso)]} ${hh69SessionDate(hh69BangkokDate(iso), { year: true })} · ${hh69BangkokClock(iso)} น.`;

export function hh69PairBoard({
  bookings,
  credits,
  members,
  nowMs,
  rounds,
  schedule,
  upcoming,
}: {
  bookings: readonly Hh69Booking[];
  credits: ReadonlyMap<string, { remaining: number; upcoming: number }>;
  members: ReadonlyMap<string, Hh69ApplicantMember> | null;
  nowMs: number;
  rounds: readonly Hh69Round[];
  schedule: Hh69Schedule;
  /** start times of the classes ahead per group; null = not read, the plan is used instead */
  upcoming: ReadonlyMap<string, readonly string[]> | null;
}): PairBoard {
  const learnersOf = new Map<string, BoardLearner[]>();
  for (const booking of bookings) {
    if (booking.cancelled_at || booking.anonymized_at) continue;
    const credit = credits.get(booking.id);
    const state = members ? hh69MemberState(members.get(booking.id)) : null;
    const learner: BoardLearner = {
      credit: credit ? credit.remaining + credit.upcoming : null,
      id: booking.id,
      memberId: state?.memberId ?? null,
      name: hh69ApplicantName(booking),
      state: state ? { label: state.label, tone: state.tone } : null,
    };
    learnersOf.set(booking.round_id, [...(learnersOf.get(booking.round_id) ?? []), learner]);
  }

  const rows = new Map<string, { cells: Map<string, BoardGroup[]>; days: string; first: string }>();
  const columns = new Set<string>();
  for (const round of [...rounds].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id))) {
    const weekdays = hh69RoundWeekdays(round);
    const time = `${hh69BangkokClock(round.starts_at)}–${hh69BangkokClock(round.ends_at)}`;
    const date = hh69BangkokDate(round.starts_at);
    // Classes not made yet ("สร้างตารางเรียน" not pressed): the group's own plan says when it meets.
    const ahead = upcoming?.get(round.id) ?? (upcoming?.size ? [] : hh69RoundSessions(round, schedule).map((session) => session.startsAt).filter((at) => Date.parse(at) > nowMs));
    const group: BoardGroup = {
      capacity: round.capacity,
      closed: !round.is_open,
      coach: round.coach,
      days: weekdays.length === 7 ? "ทุกวัน" : weekdays.map((day) => DAYS_SHORT[day]).join(" "),
      first: hh69SessionDate(date, { year: true }),
      id: round.id,
      learners: (learnersOf.get(round.id) ?? []).sort((a, b) => a.name.localeCompare(b.name, "th")),
      left: ahead.length,
      next: ahead.length ? dated(ahead[0]) : null,
      place: round.location,
      time,
    };
    columns.add(time);
    const key = `${date}:${weekdays.join("")}`;
    const row = rows.get(key) ?? { cells: new Map<string, BoardGroup[]>(), days: group.days, first: group.first };
    row.cells.set(time, [...(row.cells.get(time) ?? []), group]);
    rows.set(key, row);
  }
  const ordered = [...columns].sort();
  return { columns: ordered, rows: [...rows].map(([key, row]) => ({ cells: ordered.map((time) => row.cells.get(time) ?? []), days: row.days, first: row.first, key })) };
}

export const boardGroupName = (group: Pick<BoardGroup, "days" | "first" | "time">) => `${group.days} ${group.time} (รุ่นเริ่ม ${group.first})`;

/** What the confirm window says about one learner who changes groups. */
export function boardMove(learner: BoardLearner, from: BoardGroup, to: BoardGroup) {
  const short = learner.credit !== null && to.left !== null && to.left < learner.credit ? learner.credit - to.left : 0;
  return {
    from: boardGroupName(from),
    name: learner.name,
    start: to.next ? `เริ่มเรียนกลุ่มใหม่ ${to.next}` : "กลุ่มใหม่ไม่มีคาบที่ยังไม่ถึงแล้ว",
    to: boardGroupName(to),
    warning: short > 0 ? `กลุ่มใหม่เหลือ ${to.left} คาบ แต่มีสิทธิ์เหลือ ${learner.credit} คาบ อีก ${short} คาบต้องนัดเป็นคาบชดเชย` : null,
  };
}
