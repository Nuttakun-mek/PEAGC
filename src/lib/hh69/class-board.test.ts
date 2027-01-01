import { describe, expect, it } from "vitest";

import {
  type MoveSource,
  boardDays,
  boardNotice,
  boardOpen,
  cancelGivesBack,
  classQueueLines,
  classTap,
  groupTap,
  moveHref,
  moveOutProblem,
  moveSource,
  openPlaces,
  openPlacesAnchor,
  ownClasses,
  placeAlertLines,
  placeAlertsSent,
  ruleLines,
  sampleClassBoards,
  waitRows,
  waitedInstead,
  withBoards,
} from "./class-board";
import type { ClassBoard } from "./self-service";

const now = Date.parse("2026-12-21T09:00:00+07:00");
const at = (value: string) => Date.parse(value);

/** Own classes on 22, 25 and 29 Dec at 17:00; group 2 has a place at 18:15; group 3 is full at 19:30. */
function sample(change: (board: ClassBoard) => void = () => {}) {
  const [board] = sampleClassBoards(now);
  change(board);
  return board;
}
const find = (board: ClassBoard, group: number, index: number) => board.classes.find((row) => row.id === `sample-class-${group}-${index}`)!;
const from = (board: ClassBoard, seat: string) => moveSource(board, seat, now)!;

describe("moveHref", () => {
  it("keeps the class being moved, or goes back to the project", () => {
    expect(moveHref()).toBe("/member/classes/move");
    expect(moveHref({ booking: "b", from: "s", status: "full" })).toBe("/member/classes/move?booking=b&from=s&status=full#pick");
    expect(moveHref({ booking: "b", bypass: true, status: "moved" })).toBe("/member/classes/move?bypass=member&status=moved#project-b");
  });
});

describe("own classes", () => {
  it("gives the class back until the deadline, and always for an extra class", () => {
    const row = ownClasses(sample())[0];
    expect(cancelGivesBack(row, now)).toBe(true);
    expect(moveOutProblem(row, now)).toBeNull();
    const late = at("2026-12-21T17:00:01+07:00");
    expect(cancelGivesBack(row, late)).toBe(false);
    expect(moveOutProblem(row, late)).toContain("เลยกำหนดแล้ว");
    expect(cancelGivesBack({ ...row, is_extra: true }, late)).toBe(true);
    expect(moveOutProblem({ ...row, is_extra: true }, now)).toBe("คาบพิเศษย้ายไม่ได้");
  });
});

describe("moveSource", () => {
  it("takes only a class that is theirs and can still be moved, or credit that is left", () => {
    const board = sample();
    expect(moveSource(board, "sample-2", now)?.row?.my_seat).toBe("sample-2");
    expect(moveSource(board, "sample-2", at("2026-12-22T08:00:00+07:00"))).toBeNull();
    for (const value of [undefined, "someone-else", "credit"]) expect(moveSource(board, value, now)).toBeNull();
    expect(moveSource(sample((b) => void (b.credit = 1)), "credit", now)).toEqual({ row: null });
    expect(moveSource(sample((b) => void Object.assign(b.rules, { self_move: false, waitlist: false })), "sample-2", now)).toBeNull();
  });
});

describe("classTap", () => {
  it("takes a free class and queues for a full one", () => {
    const board = sample();
    const source = from(board, "sample-2");
    expect(classTap(board, source, find(board, 2, 1), now)).toEqual({ kind: "take" });
    expect(classTap(board, source, find(board, 3, 1), now)).toEqual({ kind: "queue", position: 1 });
  });

  it("says why a class cannot be chosen", () => {
    const board = sample();
    const source = from(board, "sample-2");
    const reason = (b: ClassBoard, s: MoveSource, group: number, index: number, ms = now) => {
      const tap = classTap(b, s, find(b, group, index), ms);
      return tap.kind === "no" ? tap.reason : tap.kind;
    };
    expect(reason(board, source, 1, 1)).toBe("คาบที่กำลังย้าย");
    expect(reason(board, source, 1, 2)).toBe("คาบของคุณ");
    expect(reason(board, source, 3, 2)).toBe("คุณรออยู่ คิวที่ 2");
    expect(reason(board, source, 2, 1, at("2026-12-22T17:00:00+07:00"))).toContain("ใกล้เวลาเรียนเกินไป");
    expect(reason(board, source, 2, 1, at("2026-12-22T18:15:00+07:00"))).toBe("คาบนี้เริ่มไปแล้ว");
    expect(reason(board, { row: null }, 2, 1)).toContain("ไม่มีสิทธิ์เรียนเหลือ");
    expect(reason(sample((b) => void (b.rules.waitlist = false)), source, 3, 1)).toBe("คาบนี้เต็มแล้ว");
    expect(reason(sample((b) => void (b.waits = 2)), source, 3, 1)).toContain("รอคิวครบจำนวน");
  });

  it("does not offer a class at the same time as another own class, apart from the one given up", () => {
    const board = sample((b) => {
      const goal = b.classes.find((row) => row.id === "sample-class-2-1")!;
      const own = b.classes.find((row) => row.id === "sample-class-1-1")!;
      Object.assign(goal, { ends_at: own.ends_at, starts_at: own.starts_at });
    });
    expect(classTap(board, from(board, "sample-2"), find(board, 2, 1), now).kind).toBe("take");
    expect(classTap(board, from(board, "sample-3"), find(board, 2, 1), now)).toEqual({ kind: "no", reason: "ตรงกับคาบเรียนอื่นของคุณ" });
  });
});

describe("boardDays", () => {
  it("groups by Bangkok day in time order and counts what can be chosen", () => {
    const board = sample();
    const days = boardDays(board, from(board, "sample-2"), now);
    expect(days.map((day) => [day.date, day.free, day.choices, day.items.length])).toEqual([
      ["2026-12-22", 1, 2, 3],
      ["2026-12-25", 1, 1, 3],
      ["2026-12-29", 1, 2, 3],
    ]);
    expect(days[0].items.map((item) => item.row.id)).toEqual(["sample-class-1-1", "sample-class-2-1", "sample-class-3-1"]);
  });
});

describe("groupTap", () => {
  it("moves to a free group, queues for a full one, and gives the reason otherwise", () => {
    const board = sample();
    const [own, free, full] = board.groups;
    expect(groupTap(board, own)).toEqual({ kind: "no", reason: "กลุ่มของคุณ" });
    expect(groupTap(board, free)).toEqual({ kind: "take" });
    expect(groupTap(board, full)).toEqual({ kind: "queue", position: 1 });
    expect(groupTap(board, { ...free, problem: "too-late" }).kind).toBe("no");
    expect(groupTap(board, { ...full, problem: "too-late" }).kind).toBe("queue");
    expect(groupTap(board, { ...full, problem: "group-closed" })).toEqual({ kind: "no", reason: "กลุ่มนี้ปิดรับ" });
    expect(groupTap(board, { ...full, my_wait: { id: "w", position: 3 } })).toEqual({ kind: "no", reason: "คุณรออยู่ คิวที่ 3" });
  });
});

describe("queues", () => {
  it("tells what the queue does with the old class", () => {
    const board = sample();
    const lines = classQueueLines(board.rules, from(board, "sample-2"), find(board, 3, 1));
    expect(lines[0]).toContain("(2 ชม. ก่อนเรียน)");
    expect(lines[1]).toContain("ยังเป็นของคุณจนกว่าจะได้ที่ใหม่");
    expect(lines[2]).toContain("หลังจากนั้นคิวนี้จะไม่ได้ที่");
    // The old class is later than the new one: it can be given up until the queue closes.
    expect(classQueueLines(board.rules, from(board, "sample-4"), find(board, 3, 1))).toHaveLength(2);
    expect(classQueueLines(board.rules, { row: null }, find(board, 3, 1))[1]).toContain("ใช้สิทธิ์ 1 ครั้ง");
  });

  it("lists the place in line and warns when the queue cannot give the place", () => {
    const board = sample();
    expect(waitRows(board, now)).toMatchObject([{ id: "sample-wait", position: 2, stuck: false }]);
    expect(waitedInstead(board, "sample-3")?.id).toBe("sample-class-3-2");
    expect(waitedInstead(board, "sample-2")).toBeNull();
    const cancelled = sample((b) => void (find(b, 1, 2).my_seat = null));
    expect(waitRows(cancelled, now)[0]).toMatchObject({ note: "ไม่มีสิทธิ์เรียนเหลือ คิวนี้จะยังไม่ได้ที่", stuck: true });
    cancelled.credit = 1; // the class came back when they cancelled it
    expect(waitRows(cancelled, now)[0].stuck).toBe(false);
    expect(waitRows(board, at("2026-12-25T08:00:00+07:00"))[0].stuck).toBe(true);
    expect(waitRows(sample((b) => void (b.rules.waitlist = false)), now)[0].stuck).toBe(true);
    const group = sample((b) => void (b.groups[2].my_wait = { id: "g", position: 1 }));
    expect(waitRows(group, now).map((row) => row.id)).toEqual(["g", "sample-wait"]);
  });
});

describe("ruleLines", () => {
  it("follows the project's settings", () => {
    const { rules } = sample();
    expect(ruleLines(rules)).toHaveLength(5);
    expect(ruleLines({ ...rules, cancel_cutoff_hours: 48 })[0]).toBe("ยกเลิกคาบได้ถึง 48 ชม. ก่อนเรียน โดยได้สิทธิ์คืน ช้ากว่านั้นยกเลิกได้ แต่เสียสิทธิ์ 1 ครั้ง");
    expect(ruleLines({ ...rules, cancel_cutoff_hours: 0 })[0]).toBe("ยกเลิกคาบได้ถึงเวลาเริ่มเรียน โดยได้สิทธิ์คืน");
    const off = { ...rules, self_cancel: false, self_move: false, waitlist: false };
    expect(ruleLines(off)).toEqual([]);
    expect([boardOpen(rules), boardOpen(off)]).toEqual([true, false]);
  });
});

describe("boardNotice", () => {
  it("has a text for every answer", () => {
    expect(boardNotice(undefined)).toBeNull();
    for (const answer of ["booked", "cancelled", "group-moved", "left", "moved", "waiting"]) expect(boardNotice(answer)?.tone).toBe("success");
    expect(boardNotice("cancelled-late")?.tone).toBe("warning");
    expect(boardNotice("full")).toEqual({ text: "คาบนี้เต็มแล้ว", tone: "error" });
    for (const answer of ["dropped", "nonsense", "toString"]) expect(boardNotice(answer)).toEqual({ text: "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง", tone: "error" });
  });
});

describe("withBoards", () => {
  it("leaves projects as they are when there is no board", () => {
    const project = { absent: 0, attended: 0, bookingId: "sample", lessons: [], remaining: 0, sessionCount: 5, title: "x", upcoming: [] };
    expect(withBoards([project], undefined)[0].board).toBeUndefined();
    expect(withBoards([project], [sample()])[0].board?.booking_id).toBe("sample");
  });

  it("takes the classes left from the board, which knows of late cancellations", () => {
    const project = { absent: 0, attended: 0, bookingId: "sample", lessons: [], remaining: 2, sessionCount: 5, title: "x", upcoming: [] };
    expect(withBoards([project], [sample((board) => void (board.credit = 1))])[0].remaining).toBe(1);
    expect(withBoards([project], [])[0].remaining).toBe(2);
  });
});

describe("open places", () => {
  it("lists free classes the learner could take, soonest first, never their own or full ones", () => {
    const board = sample();
    const rows = openPlaces(board, now);
    expect(rows.map((row) => row.round_id)).toEqual(["sample-group-2", "sample-group-2", "sample-group-2"]);
    expect(rows.map((row) => Date.parse(row.starts_at))).toEqual([...rows.map((row) => Date.parse(row.starts_at))].sort((a, b) => a - b));
    // with no credit left they are still shown: a class of theirs could move there
    expect(board.credit).toBe(0);
    expect(openPlaces({ ...board, credit: 2 }, now)).toHaveLength(3);
  });

  it("leaves out extra classes, started ones and classes past the time places are handed out", () => {
    const board = sample((b) => {
      find(b, 2, 1).is_extra = true;
      find(b, 2, 2).open_until = new Date(now - 1).toISOString();
    });
    expect(openPlaces(board, now).map((row) => row.id)).toEqual(["sample-class-2-3"]);
    expect(openPlaces(sample((b) => (b.rules = { ...b.rules, self_move: false, waitlist: false })), now)).toEqual([]);
  });

  it("is where a notice opens", () => {
    expect(openPlacesAnchor("b1")).toBe("open-b1");
  });
});

describe("place alerts", () => {
  it("says what the project sends and whether the learner turned it off", () => {
    expect(placeAlertsSent(sample())).toBe(false);
    expect(placeAlertLines(sample())).toEqual([]);
    const on = sample((b) => (b.alerts = { free: true, new: true, off: false }));
    expect(placeAlertsSent(on)).toBe(true);
    expect(placeAlertLines(on)[0]).toContain("มีที่ว่างจากการยกเลิก และผู้สอนเปิดคาบสำรองใหม่");
    const off = sample((b) => (b.alerts = { free: false, new: true, off: true }));
    expect(placeAlertLines(off)[0]).toMatch(/^ปิดการแจ้งเตือนไว้ เมื่อผู้สอนเปิดคาบสำรองใหม่/);
    expect(placeAlertsSent(sample((b) => (b.alerts = { free: false, new: false, off: false })))).toBe(false);
  });

  it("confirms turning them on or off", () => {
    expect(boardNotice("alerts-on")).toEqual({ text: "เปิดการแจ้งเตือนที่ว่างแล้ว", tone: "success" });
    expect(boardNotice("alerts-off")).toEqual({ text: "ปิดการแจ้งเตือนที่ว่างแล้ว", tone: "success" });
  });
});
