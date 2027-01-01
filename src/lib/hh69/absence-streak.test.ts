import { describe, expect, it } from "vitest";

import { type AbsenceLearner, type AbsenceSeat, type AbsenceSession, hh69AbsenceStreaks } from "./absence-streak";

const now = Date.parse("2026-12-24T12:00:00Z");
const learner = (id: string, extra: Partial<AbsenceLearner> = {}): AbsenceLearner => ({
  anonymized_at: null,
  cancelled_at: null,
  first_name: `ชื่อ${id}`,
  id,
  last_name: "ทดสอบ",
  nickname: null,
  phone: "0812345678",
  round_id: "r1",
  ...extra,
});
let n = 0;
const session = (day: number, seats: Array<[string, AbsenceSeat["status"]]>, extra: Partial<AbsenceSession> = {}): AbsenceSession => ({
  ends_at: `2026-12-${String(day).padStart(2, "0")}T11:00:00Z`,
  id: `s${(n += 1)}`,
  round_id: "r1",
  seats: seats.map(([booking_id, status]) => ({ booking_id, status })),
  starts_at: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`,
  status: "scheduled",
  ...extra,
});

describe("hh69AbsenceStreaks", () => {
  it("counts absences in a row from the latest class and stops at an attended one", () => {
    const rows = hh69AbsenceStreaks({
      learners: [learner("a"), learner("b")],
      nowMs: now,
      sessions: [
        session(10, [["a", "absent"], ["b", "absent"]]),
        session(14, [["a", "attended"], ["b", "absent"]]),
        session(17, [["a", "absent"], ["b", "late"]]),
        session(21, [["a", "absent"], ["b", "absent"]]),
      ],
    });
    expect(rows.map((row) => [row.bookingId, row.streak, row.absentTotal, row.finished])).toEqual([["a", 2, 3, 4]]);
    expect(rows[0].lastMissedAt).toBe("2026-12-21T10:00:00Z");
  });

  it("skips cancelled classes, cancelled seats, unmarked seats and classes not ended yet", () => {
    const rows = hh69AbsenceStreaks({
      learners: [learner("a")],
      nowMs: now,
      sessions: [
        session(14, [["a", "absent"]]),
        session(17, [["a", "attended"]], { status: "cancelled" }),
        session(18, [["a", "cancelled"]]),
        session(21, [["a", "booked"]]),
        session(22, [["a", "absent"]]),
        session(24, [["a", "attended"]], { ends_at: "2026-12-24T13:00:00Z", starts_at: "2026-12-24T11:30:00Z" }),
      ],
    });
    expect(rows.map((row) => row.streak)).toEqual([2]);
  });

  it("leaves out learners who left or whose data was removed, and single absences", () => {
    const rows = hh69AbsenceStreaks({
      learners: [learner("a", { cancelled_at: "2026-12-20T00:00:00Z" }), learner("b", { anonymized_at: "2026-12-20T00:00:00Z" }), learner("c")],
      nowMs: now,
      sessions: [session(17, [["a", "absent"], ["b", "absent"], ["c", "attended"]]), session(21, [["a", "absent"], ["b", "absent"], ["c", "absent"]])],
    });
    expect(rows).toEqual([]);
  });

  it("puts the longest run first", () => {
    const rows = hh69AbsenceStreaks({
      learners: [learner("a"), learner("b")],
      nowMs: now,
      sessions: [session(14, [["b", "absent"]]), session(17, [["a", "absent"], ["b", "absent"]]), session(21, [["a", "absent"], ["b", "absent"]])],
    });
    expect(rows.map((row) => [row.bookingId, row.streak])).toEqual([
      ["b", 3],
      ["a", 2],
    ]);
  });
});
