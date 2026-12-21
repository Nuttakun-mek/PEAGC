import { describe, expect, it } from "vitest";

import { boardMove, hh69PairBoard } from "./pair-board";
import type { Hh69Booking, Hh69Round } from "./types";

const round = (id: string, starts: string, ends: string, weekdays: number[], extra: Partial<Hh69Round> = {}) =>
  ({ booked: 0, capacity: 2, coach: "โปรเอ", ends_at: ends, id, is_open: true, location: "สนาม", starts_at: starts, weekdays, ...extra }) as Hh69Round;
const booking = (id: string, round_id: string, first_name: string, extra: Partial<Hh69Booking> = {}) =>
  ({ anonymized_at: null, cancelled_at: null, first_name, id, last_name: "ทดสอบ", nickname: "-", round_id, ...extra }) as Hh69Booking;

// Monday and Thursday at 17:00 and 18:15 from 21 Dec, Tuesday and Friday at 17:00 from 22 Dec.
const rounds = [
  round("c", "2026-12-22T10:00:00Z", "2026-12-22T11:00:00Z", [2, 5], { is_open: false }),
  round("b", "2026-12-21T11:15:00Z", "2026-12-21T12:15:00Z", [1, 4]),
  round("a", "2026-12-21T10:00:00Z", "2026-12-21T11:00:00Z", [1, 4]),
];
const make = (over: Partial<Parameters<typeof hh69PairBoard>[0]> = {}) =>
  hh69PairBoard({
    bookings: [booking("1", "a", "หนึ่ง"), booking("2", "a", "สอง", { cancelled_at: "2026-12-20T00:00:00Z" }), booking("3", "b", "สาม")],
    credits: new Map([["1", { remaining: 1, upcoming: 9 }]]),
    members: null,
    nowMs: Date.parse("2026-12-21T00:00:00Z"),
    rounds,
    schedule: { session_count: 10, skip_dates: [] },
    upcoming: null,
    ...over,
  });

describe("pairing board", () => {
  it("puts groups that start together in one row and the same time in one column", () => {
    const board = make();
    expect(board.columns).toEqual(["17:00–18:00", "18:15–19:15"]);
    expect(board.rows.map((row) => [row.days, row.first, row.cells.map((cell) => cell.map((group) => group.id))])).toEqual([
      ["จ. พฤ.", "21 ธ.ค. 69", [["a"], ["b"]]],
      ["อ. ศ.", "22 ธ.ค. 69", [["c"], []]],
    ]);
    const [a] = board.rows[0].cells[0];
    expect(a.learners.map((learner) => learner.name)).toEqual(["หนึ่ง ทดสอบ"]); // cancelled left out, "-" not shown
    expect(board.rows[1].cells[0][0].closed).toBe(true);
  });

  it("knows the next class from the sessions, or from the plan before they are made", () => {
    expect(make().rows[0].cells[0][0]).toMatchObject({ left: 10, next: "จ. 21 ธ.ค. 69 · 17:00 น." });
    const board = make({ upcoming: new Map([["a", ["2026-12-24T10:00:00Z", "2026-12-28T10:00:00Z"]]]) });
    expect(board.rows[0].cells[0][0]).toMatchObject({ left: 2, next: "พฤ. 24 ธ.ค. 69 · 17:00 น." });
    expect(board.rows[0].cells[1][0]).toMatchObject({ left: 0, next: null });
  });

  it("says who goes where, from when, and warns when the new group is too far along", () => {
    const board = make({ upcoming: new Map([["b", ["2026-12-24T11:15:00Z"]]]) });
    const [[a], [b]] = board.rows[0].cells;
    expect(boardMove(a.learners[0], a, b)).toEqual({
      from: "จ. พฤ. 17:00–18:00 (รุ่นเริ่ม 21 ธ.ค. 69)",
      name: "หนึ่ง ทดสอบ",
      start: "เริ่มเรียนกลุ่มใหม่ พฤ. 24 ธ.ค. 69 · 18:15 น.",
      to: "จ. พฤ. 18:15–19:15 (รุ่นเริ่ม 21 ธ.ค. 69)",
      warning: "กลุ่มใหม่เหลือ 1 คาบ แต่มีสิทธิ์เหลือ 10 คาบ อีก 9 คาบต้องนัดเป็นคาบชดเชย",
    });
    expect(boardMove(b.learners[0], b, a).warning).toBeNull(); // credit not known: no guess
  });
});
