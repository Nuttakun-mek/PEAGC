/**
 * "ขาดเรียนติดกัน": learners whose latest finished classes are absences in a row, so staff and the
 * instructor can call them before they drop out. Pure: the page loads the sessions and seats.
 *
 * Counting, per learner, newest class first:
 *   - only classes that have ended and were not cancelled, and seats the learner did not cancel;
 *   - "absent" counts (also when a make-up was given: they still missed the class);
 *   - "attended" / "late" ends the run;
 *   - a seat nobody marked yet ("booked" after the class) is skipped, it neither counts nor ends.
 */

export type AbsenceSeat = { booking_id: string; status: "absent" | "attended" | "booked" | "cancelled" | "late" };
export type AbsenceSession = { ends_at: string; id: string; round_id: string | null; seats: AbsenceSeat[]; starts_at: string; status: "cancelled" | "scheduled" };
export type AbsenceLearner = {
  anonymized_at: string | null;
  cancelled_at: string | null;
  first_name: string;
  id: string;
  last_name: string;
  nickname: string | null;
  phone: string | null;
  round_id: string;
};

export type AbsenceRow = {
  /** absences among all finished classes */
  absentTotal: number;
  bookingId: string;
  /** finished classes counted (marked) */
  finished: number;
  /** start of the latest missed class */
  lastMissedAt: string;
  name: string;
  nickname: string | null;
  phone: string | null;
  roundId: string;
  /** absences in a row up to the latest marked class */
  streak: number;
};

/** Two missed classes in a row is when staff are asked to call. */
export const ABSENCE_STREAK_MIN = 2;

export function hh69AbsenceStreaks({
  learners,
  minStreak = ABSENCE_STREAK_MIN,
  nowMs,
  sessions,
}: {
  learners: readonly AbsenceLearner[];
  minStreak?: number;
  nowMs: number;
  sessions: readonly AbsenceSession[];
}): AbsenceRow[] {
  const finished = sessions
    .filter((session) => session.status === "scheduled" && Date.parse(session.ends_at) <= nowMs)
    .sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at) || b.id.localeCompare(a.id));
  const seatsOf = new Map<string, Array<{ startsAt: string; status: AbsenceSeat["status"] }>>();
  for (const session of finished) {
    for (const seat of session.seats) {
      if (seat.status === "cancelled" || seat.status === "booked") continue;
      const list = seatsOf.get(seat.booking_id) ?? [];
      list.push({ startsAt: session.starts_at, status: seat.status });
      seatsOf.set(seat.booking_id, list);
    }
  }

  const rows: AbsenceRow[] = [];
  for (const learner of learners) {
    if (learner.cancelled_at || learner.anonymized_at) continue;
    const seats = seatsOf.get(learner.id) ?? [];
    let streak = 0;
    for (const seat of seats) {
      if (seat.status !== "absent") break;
      streak += 1;
    }
    if (streak < minStreak) continue;
    rows.push({
      absentTotal: seats.filter((seat) => seat.status === "absent").length,
      bookingId: learner.id,
      finished: seats.length,
      lastMissedAt: seats[0].startsAt,
      name: `${learner.first_name} ${learner.last_name}`.trim(),
      nickname: learner.nickname,
      phone: learner.phone,
      roundId: learner.round_id,
      streak,
    });
  }
  return rows.sort((a, b) => b.streak - a.streak || Date.parse(b.lastMissedAt) - Date.parse(a.lastMissedAt) || a.name.localeCompare(b.name, "th"));
}
