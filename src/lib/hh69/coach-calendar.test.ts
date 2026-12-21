import { describe, expect, it } from "vitest";

import { monthlyTeaching } from "../lessons/coach-view";
import { groupNumber, learnerText, projectNote } from "../lessons/project-sessions";
import type { ClassLearner } from "./class-learners";
import { type CoachClassRow, coachCalendarClasses, coachChangeText, coachClass, coachTaught } from "./coach-calendar";

const row = (session_id: string, day: number, seat_id: string | null): CoachClassRow => ({
  capacity: 2,
  cohort_title: "คนละครึ่ง",
  ends_at: `2026-12-${day}T12:30:00+00:00`,
  kind: "regular",
  location: null,
  seat_id,
  session_id,
  session_index: 5,
  starts_at: `2026-12-${day}T11:00:00+00:00`,
});
const learner = (seat_id: string, first_name: string, lesson_no: number | null): ClassLearner => ({
  first_name, is_member: true, last_name: "ใจดี", lesson_no, nickname: null, phone: "0811111111", remaining: 0, seat_id, seat_status: "booked", session_count: 10, session_id: "s1",
});
const rows = [row("s1", 21, "a"), row("s1", 21, "b"), row("s2", 28, null)];
const learners = new Map([learner("a", "สมชาย", 5), learner("b", "กมล", 4)].map((item) => [item.seat_id, item]));

describe("an instructor's project classes", () => {
  it("shows one class per session, with each learner's own number behind the name", () => {
    const [first, empty, ...rest] = coachCalendarClasses(rows, learners, "โปรจั๊ม");
    expect(rest).toEqual([]);
    expect(first).toMatchObject({ date: "2026-12-21", end_time: "19:30", start_time: "18:00", taken: 2, title: "คนละครึ่ง" });
    expect(first.learners.map(learnerText)).toEqual(["กมล 4/10", "สมชาย 5/10"]);
    expect(groupNumber(first)).toBeNull();
    expect([projectNote(first), empty.taken]).toEqual(["", 0]);
  });

  it("opens one class, and nothing for one that is not theirs", () => {
    expect(coachClass(rows, learners, "s1")?.learners).toHaveLength(2);
    expect(coachClass(rows, learners, "s2")?.learners).toEqual([]);
    expect(coachClass(rows, learners, "other")).toBeNull();
  });

  it("counts each class once in the month's hours", () => {
    const taught = coachTaught(rows, "me");
    expect(monthlyTeaching(taught, "me", "2026-12", Date.parse("2026-12-22T00:00:00+07:00"))).toMatchObject({ hours: 3, planned: 1, rounds: 2, taught: 1, taughtHours: 1.5 });
  });

  it("tells each change from this instructor's side", () => {
    const base = { at: "", id: 1, joined: null, kind: "class" as const, learner: "", left_from: null };
    expect(coachChangeText({ ...base, joined: "คาบ ก", left_from: "คาบ ข" })).toBe("ย้ายจากคาบ ข ไปคาบ ก");
    expect(coachChangeText({ ...base, joined: "กลุ่ม ก" })).toBe("เข้ามาในกลุ่ม ก");
    expect(coachChangeText({ ...base, left_from: "คาบ ข" })).toBe("ย้ายออกจากคาบ ข");
    expect(coachChangeText({ ...base, kind: "cancel", left_from: "คาบ ข" })).toBe("ยกเลิกคาบ ข");
  });
});
