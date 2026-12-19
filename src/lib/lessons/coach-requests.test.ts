import { describe, expect, it } from "vitest";

import { lessonStartAt } from "./booking";
import {
  type CoachRequestRow,
  adminCoachQueue,
  applySampleNeedsCoach,
  coachRequestFlags,
  coachRequestOutcome,
  coachRequestStatusLabel,
  coachRequestTone,
  describeCoachRequest,
  isRequestableSlot,
  learnersToNotify,
  needsCoach,
  sampleCoachRequests,
} from "./coach-requests";
import { lessonSampleData, sampleLessonIds } from "./sample-data";

const today = "2026-11-26";
const now = lessonStartAt(today, "12:00").getTime();
const names = new Map([
  [sampleLessonIds.coachA, "ธนพล ใจดี (โปรต้น)"],
  [sampleLessonIds.coachB, "สุภาวดี แสงทอง (โปรแนน)"],
]);

function row(extra: Partial<CoachRequestRow>): CoachRequestRow {
  return {
    coach_id: sampleLessonIds.coachA,
    created_at: "2026-11-25T10:00:00.000Z",
    decided_at: null,
    decision_note: null,
    id: "r1",
    kind: "leave",
    new_coach_id: null,
    reason: "ลาป่วย",
    slot: {
      archived_at: null,
      capacity: 4,
      coach_id: sampleLessonIds.coachA,
      coach_name: "ธนพล ใจดี (โปรต้น)",
      end_time: "17:30:00",
      id: "s1",
      lesson_date: "2026-11-28",
      seats_taken: 3,
      start_time: "16:30:00",
      status: "open",
      title: "กอล์ฟพื้นฐาน",
      venue: null,
      waitlist_count: 1,
    },
    slot_id: "s1",
    status: "pending",
    target_coach_id: null,
    ...extra,
  };
}

describe("coach request labels", () => {
  it("describes the request and the outcome in Thai", () => {
    expect(describeCoachRequest({ kind: "leave", target_coach_id: null }, names)).toBe("ขอลา");
    expect(describeCoachRequest({ kind: "swap", target_coach_id: sampleLessonIds.coachB }, names)).toBe("ขอให้ สุภาวดี แสงทอง (โปรแนน) สอนแทน");
    expect(coachRequestOutcome({ decision_note: null, kind: "swap", new_coach_id: sampleLessonIds.coachB, status: "approved" }, names)).toBe(
      "สุภาวดี แสงทอง (โปรแนน) สอนแทน",
    );
    expect(coachRequestOutcome({ decision_note: null, kind: "leave", new_coach_id: null, status: "approved" }, names)).toBe(
      "อนุมัติลาแล้ว ชมรมกำลังหาผู้สอนแทน",
    );
    expect(coachRequestOutcome({ decision_note: "ไม่มีคนว่าง", kind: "leave", new_coach_id: null, status: "rejected" }, names)).toBe(
      "ไม่อนุมัติ: ไม่มีคนว่าง",
    );
    expect(coachRequestStatusLabel("pending")).toBe("รออนุมัติ");
    expect(coachRequestStatusLabel("weird")).toBe("ไม่ทราบสถานะ");
    expect(coachRequestTone("pending")).toBe("warning");
    expect(coachRequestTone("approved")).toBe("success");
    expect(coachRequestTone("rejected")).toBe("danger");
    expect(coachRequestTone(null)).toBe("neutral");
  });
});

describe("admin queue", () => {
  it("keeps pending requests and rounds without a coach that are still ahead", () => {
    const pending = row({ id: "p1" });
    const later = row({ id: "p2", slot: { ...row({}).slot!, id: "s2", lesson_date: "2026-11-27" }, slot_id: "s2" });
    const started = row({ id: "p3", slot: { ...row({}).slot!, id: "s3", lesson_date: today, start_time: "08:00:00" }, slot_id: "s3" });
    const left = row({ id: "a1", slot: { ...row({}).slot!, coach_id: null, coach_name: null, id: "s4" }, slot_id: "s4", status: "approved" });
    const replaced = row({ id: "a2", new_coach_id: sampleLessonIds.coachB, slot: { ...row({}).slot!, id: "s5" }, slot_id: "s5", status: "approved" });
    const pickedLater = row({ id: "a3", slot: { ...row({}).slot!, coach_id: sampleLessonIds.coachB, id: "s6" }, slot_id: "s6", status: "approved" });
    const cancelledRound = row({ id: "a4", slot: { ...row({}).slot!, coach_id: null, coach_name: null, id: "s7", status: "cancelled" }, slot_id: "s7", status: "approved" });

    const queue = adminCoachQueue([pending, later, started, left, replaced, pickedLater, cancelledRound], now);
    expect(queue.pending.map((item) => item.id)).toEqual(["p2", "p1"]);
    expect(queue.needsCoach.map((item) => item.id)).toEqual(["a1"]);
    expect(needsCoach(replaced)).toBe(false);
    expect(needsCoach(pickedLater)).toBe(false);

    const flags = coachRequestFlags(queue);
    expect(flags.s1).toEqual({ kind: "leave", requestId: "p1", state: "pending" });
    expect(flags.s4.state).toBe("needs_coach");
    expect(flags.s5).toBeUndefined();
  });

  it("knows which rounds can still be asked about", () => {
    expect(isRequestableSlot({ lesson_date: "2026-11-28", start_time: "16:30:00", status: "open" }, now)).toBe(true);
    expect(isRequestableSlot({ lesson_date: today, start_time: "11:59:00", status: "open" }, now)).toBe(false);
    expect(isRequestableSlot({ lesson_date: "2026-11-28", start_time: "16:30:00", status: "cancelled" }, now)).toBe(false);
    expect(isRequestableSlot({ archived_at: "2026-11-20T00:00:00Z", lesson_date: "2026-11-28", start_time: "16:30:00", status: "open" }, now)).toBe(false);
    expect(learnersToNotify({ seats_taken: 3, waitlist_count: 2 })).toBe(5);
    expect(learnersToNotify(null)).toBe(0);
  });
});

describe("sample requests", () => {
  it("show a pending swap, a pending leave and one round that needs a coach", () => {
    const requests = sampleCoachRequests(today);
    const queue = adminCoachQueue(requests, now);
    expect(queue.pending.map((item) => item.kind)).toEqual(["swap", "leave"]);
    expect(queue.needsCoach).toHaveLength(1);
    const slots = applySampleNeedsCoach(lessonSampleData(today).slots, requests);
    const open = slots.find((slot) => slot.id === queue.needsCoach[0].slot_id);
    expect(open?.coach_id).toBeNull();
    expect(slots.filter((slot) => slot.coach_id === null)).toHaveLength(1);
  });
});
