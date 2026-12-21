import { type ProjectSession, toProjectSession } from "../lessons/project-sessions";
import type { LessonSlotRow } from "../lessons/types";

import { hh69BangkokClock, hh69BangkokDate } from "./admin";
import { type ClassLearner, lessonNumber } from "./class-learners";

/**
 * The project classes one instructor teaches, for the calendar and the monthly hours on /coach.
 * Pure: the reads are in coach-calendar-load.ts.
 */

/** A row of hh69.coach_sessions: one per learner, or one without a seat for an empty class. */
export type CoachClassRow = {
  capacity: number;
  cohort_title: string;
  ends_at: string;
  is_extra?: boolean;
  kind: "makeup" | "regular";
  location: string | null;
  seat_id: string | null;
  session_id: string;
  session_index: number | null;
  starts_at: string;
};

const oncePerClass = (rows: readonly CoachClassRow[]) => [...new Map(rows.map((row) => [row.session_id, row])).values()];

const learnersOf = (learners: ReadonlyMap<string, ClassLearner>, sessionId: string) => [...learners.values()].filter((row) => row.session_id === sessionId);

export function coachCalendarClasses(rows: readonly CoachClassRow[], learners: ReadonlyMap<string, ClassLearner>, coach: string): ProjectSession[] {
  return oncePerClass(rows).map((row) => {
    const seats = learnersOf(learners, row.session_id);
    return toProjectSession(
      {
        capacity: row.capacity,
        coach_name: coach,
        cohort_id: "",
        cohorts: { session_count: seats[0]?.session_count, title: row.cohort_title },
        ends_at: row.ends_at,
        id: row.session_id,
        is_extra: row.is_extra,
        kind: row.kind,
        seats: seats.map((seat) => ({ bookings: { first_name: seat.first_name, nickname: seat.nickname }, id: seat.seat_id, status: seat.seat_status })),
        session_index: row.session_index,
        starts_at: row.starts_at,
        status: "scheduled",
      },
      { numberOf: (seat) => lessonNumber(learners.get(seat)) },
    );
  });
}

/** One class with everyone in it, for the panel. */
export type CoachClass = CoachClassRow & { learners: ClassLearner[] };

export function coachClass(rows: readonly CoachClassRow[], learners: ReadonlyMap<string, ClassLearner>, sessionId: string): CoachClass | null {
  const row = rows.find((item) => item.session_id === sessionId);
  return row ? { ...row, learners: learnersOf(learners, sessionId) } : null;
}

/** As rounds, so project classes count in "ชั่วโมงสอน" with the club's own. */
export function coachTaught(rows: readonly CoachClassRow[], coachId: string): Array<Pick<LessonSlotRow, "coach_id" | "end_time" | "lesson_date" | "start_time" | "status">> {
  return oncePerClass(rows).map((row) => ({
    coach_id: coachId,
    end_time: hh69BangkokClock(row.ends_at),
    lesson_date: hh69BangkokDate(row.starts_at),
    start_time: hh69BangkokClock(row.starts_at),
    status: "open",
  }));
}

/** A row of hh69.coach_changes: a learner who came into or left this instructor's classes. */
export type CoachChange = { at: string; id: number; joined: string | null; kind: "cancel" | "class" | "group"; learner: string; left_from: string | null };

export function coachChangeText(change: CoachChange) {
  if (change.left_from && change.joined) return `ย้ายจาก${change.left_from} ไป${change.joined}`;
  if (change.joined) return `เข้ามาใน${change.joined}`;
  return change.kind === "cancel" ? `ยกเลิก${change.left_from}` : `ย้ายออกจาก${change.left_from}`;
}

/** Preview data (bypass mode): the class of sampleProjectSessions. */
export function sampleCoachClass(id: string, today: string): CoachClass {
  const learner = (seat_id: string, first_name: string, nickname: string, lesson_no: number, is_member: boolean): ClassLearner => ({
    first_name, is_member, last_name: "ตัวอย่าง", lesson_no, nickname, phone: "0812345678", remaining: is_member ? 0 : 1, seat_id, seat_status: "booked", session_count: 10, session_id: id,
  });
  return {
    capacity: 2,
    cohort_title: "กอล์ฟคนละครึ่ง รุ่น 1",
    ends_at: `${today}T20:00:00+07:00`,
    kind: "regular",
    learners: [learner("sample-1", "สมาชิก", "หนึ่ง", 5, true), learner("sample-2", "ผู้เรียน", "สอง", 4, false)],
    location: "สนามไดรฟ์กอล์ฟตัวอย่าง",
    seat_id: "sample-1",
    session_id: id,
    session_index: 5,
    starts_at: `${today}T19:00:00+07:00`,
  };
}
