import { describe, expect, it } from "vitest";

import { type MoveRow, type WaitRow, moveEntry, needsStaff, waitNotices, waitQueues, waitResult } from "./waits";

const now = Date.parse("2027-01-04T10:00:00+07:00");
const name = (first_name: string, nickname: string | null = null) => ({ first_name, last_name: "ใจดี", nickname });
const group = { ends_at: "2027-01-04T20:00:00+07:00", starts_at: "2027-01-04T19:00:00+07:00", weekdays: [1] };
const session = {
  capacity: 2,
  coach_name: null,
  ends_at: "2027-01-05T20:00:00+07:00",
  is_extra: false,
  kind: "regular",
  rounds: { coach: "โปรจั๊ม" },
  seats: [{ status: "booked" }, { status: "booked" }],
  session_index: 3,
  starts_at: "2027-01-05T19:00:00+07:00",
  status: "scheduled",
};

function wait(id: string, patch: Partial<WaitRow> = {}): WaitRow {
  return {
    bookings: { ...name("สมชาย", "ชาย"), rounds: group },
    cohort_id: "c1",
    cohorts: { is_test: false, title: "คนละครึ่ง", waitlist_auto_hours: 2, waitlist_enabled: true },
    created_at: `2027-01-01T0${id}:00:00+00:00`,
    give_up: null,
    id,
    last_problem: null,
    round_id: null,
    rounds: null,
    session_id: "s1",
    sessions: session,
    ...patch,
  };
}
const oneSeatFree = { ...session, seats: [{ status: "booked" }, { status: "cancelled" }] };
const forGroup = { round_id: "r1", rounds: { ...group, booked: 2, capacity: 2, coach: "โปรจั๊ม" }, session_id: null, sessions: null };

describe("the queue as staff see it", () => {
  it("puts everyone waiting for the same class in one queue, first in line first", () => {
    const [queue, ...rest] = waitQueues([wait("1"), wait("2", { bookings: { ...name("กมล", "-"), rounds: group } })], now);
    expect(rest).toEqual([]);
    expect(queue).toMatchObject({ coach: "โปรจั๊ม", free: 0, kind: "class", note: null, targetId: "s1" });
    expect(queue.label).toMatch(/19:00–20:00 น\. · ครั้งที่ 3$/);
    expect(queue.people.map((person) => person.name)).toEqual(["สมชาย ใจดี (ชาย)", "กมล ใจดี"]);
    expect(needsStaff(queue)).toBe(false);
  });

  it("leaves out classes that have started or are cancelled", () => {
    const started = { ...session, starts_at: new Date(now).toISOString() };
    expect(waitQueues([wait("1", { sessions: started }), wait("2", { session_id: "s2", sessions: { ...session, status: "cancelled" } })], now)).toEqual([]);
  });

  it("lists classes by time, then groups", () => {
    const earlier = { ...session, starts_at: "2027-01-04T19:00:00+07:00" };
    expect(waitQueues([wait("1", forGroup), wait("2"), wait("3", { session_id: "s0", sessions: earlier })], now).map((queue) => queue.targetId)).toEqual(["s0", "s1", "r1"]);
  });

  it("says why a free place was not given out: too close to the class, for the whole queue", () => {
    const soon = { ...oneSeatFree, starts_at: "2027-01-04T11:59:00+07:00" };
    const [queue] = waitQueues([wait("1", { last_problem: "overlap", sessions: soon })], now);
    expect(queue).toMatchObject({ free: 1, note: "เหลือไม่ถึง 2 ชม. ก่อนเรียน ระบบจึงไม่จัดให้เอง" });
    expect(queue.people[0].why).toBeNull();
    // Exactly at the limit the system still does it itself.
    expect(waitQueues([wait("1", { sessions: { ...soon, starts_at: "2027-01-04T12:00:00+07:00" } })], now)[0].note).toBeNull();
  });

  it("says why a free place was not given out: each person's own reason, or the queue is switched off", () => {
    const [queue] = waitQueues([wait("1", { last_problem: "not-linked", sessions: oneSeatFree }), wait("2", { sessions: oneSeatFree })], now);
    expect(queue.people.map((person) => person.why)).toEqual(["ใบสมัครยังไม่ผูกกับสมาชิก", "มีที่ว่างแล้ว แต่ระบบยังไม่ได้จัดให้"]);
    const off = { is_test: false, title: "คนละครึ่ง", waitlist_auto_hours: 2, waitlist_enabled: false };
    expect(waitQueues([wait("1", { cohorts: off, sessions: oneSeatFree })], now)[0].note).toContain("ปิดคิวรอ");
    // A reason from an earlier free place says nothing while the class is full.
    expect(waitQueues([wait("1", { last_problem: "not-linked" })], now)[0].people[0].why).toBeNull();
  });

  it("tells what they leave: the class they offered, or their present group", () => {
    const offered = { sessions: { starts_at: "2027-01-07T18:00:00+07:00" }, status: "booked" };
    const text = (row: WaitRow) => waitQueues([row], now)[0].people[0].givesUp;
    expect(text(wait("1"))).toBeNull();
    expect(text(wait("1", { give_up: offered }))).toMatch(/^คาบ พฤ\. 7 ม\.ค\. 70 18:00 น\.$/);
    expect(text(wait("1", { give_up: { ...offered, status: "attended" } }))).toContain("เช็กชื่อไปแล้ว");
    expect(text(wait("1", forGroup))).toContain("กลุ่มทุกวันจันทร์ 19:00–20:00 น.");
  });

  it("counts free places per project for the lesson pages, test projects left out", () => {
    const free = { ...forGroup, rounds: { ...forGroup.rounds, booked: 1 } };
    const rows = [wait("1", { sessions: oneSeatFree }), wait("2", { session_id: "s2" }), wait("3", free)];
    expect(waitNotices(waitQueues(rows, now))).toEqual([{ classes: 1, cohortId: "c1", groups: 1, title: "คนละครึ่ง" }]);
    expect(waitNotices(waitQueues(rows.map((row) => ({ ...row, cohorts: { ...row.cohorts, is_test: true } })), now))).toEqual([]);
  });
});

describe("the answer to the staff buttons", () => {
  it("is a success or says what is in the way", () => {
    expect([waitResult("booked").done, waitResult("moved").done, waitResult("dropped").done]).toEqual([true, true, true]);
    expect(waitResult("no-credit")).toEqual({ done: false, text: "ทำรายการไม่ได้: ไม่มีสิทธิ์เรียนเหลือ" });
    expect(waitResult("failed").done).toBe(false);
  });
});

describe("who moved where", () => {
  const row: MoveRow = {
    bookings: { ...name("สมชาย", "ชาย"), anonymized_at: null },
    created_at: "2027-01-01T03:00:00+00:00",
    from_class: { starts_at: "2027-01-05T19:00:00+07:00" },
    from_group: group,
    id: 1,
    kind: "class",
    to_class: { starts_at: "2027-01-07T18:00:00+07:00" },
    to_group: group,
    via: "waitlist",
    seats: null,
  };

  it("reads as a move, a class taken, or a cancellation", () => {
    expect(moveEntry(row)).toMatchObject({ action: "ย้ายคาบ", by: "คิวรอ", from: "อ. 5 ม.ค. 70 19:00 น.", name: "สมชาย ใจดี (ชาย)", to: "พฤ. 7 ม.ค. 70 18:00 น." });
    expect(moveEntry({ ...row, from_class: null, via: "self" })).toMatchObject({ action: "ลงคาบ", by: "ผู้เรียนเอง", from: null });
    expect(moveEntry({ ...row, kind: "cancel", to_class: null })).toMatchObject({ action: "ยกเลิกคาบ", to: null });
    expect(moveEntry({ ...row, kind: "group", to_group: null, via: "staff" })).toMatchObject({ action: "ย้ายกลุ่ม", by: "เจ้าหน้าที่", to: "กลุ่มที่ลบไปแล้ว" });
  });

  it("offers to give a class back only when it was cancelled too late", () => {
    const cancelled = { ...row, kind: "cancel" as const, to_class: null };
    expect(moveEntry({ ...cancelled, seats: { credit_kept: true, id: "seat" } }).lateSeat).toBe("seat");
    expect(moveEntry({ ...cancelled, seats: { credit_kept: false, id: "seat" } }).lateSeat).toBeNull();
    expect(moveEntry(row).lateSeat).toBeNull();
  });

  it("does not show the placeholder name of an erased application", () => {
    expect(moveEntry({ ...row, bookings: { ...name("-"), anonymized_at: "2027-02-01T00:00:00Z" } }).name).toBe("ลบข้อมูลส่วนบุคคลแล้ว");
  });
});
