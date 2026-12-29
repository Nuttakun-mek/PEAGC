import { describe, expect, it } from "vitest";

import { type MyEventRow, eventState, isOwnRegistration, myEventLink, needsAction, noticeLink, rankLabel, readMyEvent, refundNote } from "./my-events";

const now = new Date("2027-01-10T03:00:00Z");

type EventRow = Extract<MyEventRow["events"], { name: string }>;

const event: EventRow = {
  archived_at: null,
  competitions: [],
  entry_mode: "form_public",
  event_date: "2027-01-20",
  event_type: "tournament",
  member_price: "500.00",
  name: "คัดตัวทดสอบ",
  pairing_published_at: null,
  selection_enabled: true,
  selection_published_at: null,
  slip_with_entry: true,
  status: "open",
  tee_off_time: "07:00:00",
  venue: "สนามทดสอบ",
};

const base: MyEventRow = {
  checked_in_at: null,
  created_at: "2027-01-02T03:00:00+00:00",
  division: "ชาย",
  event_entries: { review_reason: null, review_status: "waiting" },
  event_id: "event-1",
  event_pairing_groups: null,
  event_selections: null,
  events: event,
  flight: null,
  gross_score: null,
  id: "registration-1",
  net_score: null,
  overall_rank: null,
  payment_records: [],
  score_status: "not_entered",
  stableford_points: null,
  status: "pending_review",
  verified_scores: [],
};

function read(row: Partial<MyEventRow> = {}, changes: Partial<EventRow> = {}, seesMoney = true) {
  const answer = readMyEvent({ ...base, ...row, events: { ...event, ...changes } }, now, seesMoney);
  if (!answer) throw new Error("expected an event");
  return answer;
}
const slip = (status: string, at = "2027-01-02T03:01:00+00:00") => ({ created_at: at, status });
const approved = { review_reason: null, review_status: "approved" as const };
const oneTap = { entry_mode: "member" };

describe("readMyEvent", () => {
  it("skips an event the reader may not see", () => {
    expect(readMyEvent({ ...base, events: null }, now)).toBeNull();
  });

  it("reads related rows as an object or as a list of one", () => {
    const listed = readMyEvent({ ...base, event_entries: [{ review_reason: "ขาดเลขสมาชิก", review_status: "returned" }], events: [event] }, now);
    expect(listed).toMatchObject({ fee: 500, name: "คัดตัวทดสอบ", reason: "ขาดเลขสมาชิก", situation: "returned" });
  });

  it("keeps the group of a form event back until the pairings are published", () => {
    const grouped = { event_entries: approved, event_pairing_groups: { group_no: 3, start_hole: 1, tee_time: "07:20:00" }, status: "paid" };
    expect(read(grouped).group).toBeNull();
    expect(read(grouped, { pairing_published_at: "2027-01-09T00:00:00Z" }).group).toEqual({ no: 3, startHole: 1, teeTime: "07:20:00" });
    expect(read({ ...grouped, event_entries: null }, oneTap).group).toMatchObject({ no: 3 });
  });

  it("goes by how this person entered, not by the way in the event offers now", () => {
    // Signed up with one press, then staff opened the form: the slip is still sent from the member page.
    const onePress = { event_entries: null, status: "pending_payment" };
    expect(read(onePress)).toMatchObject({ onForm: false, owesSlip: true, situation: "pay" });
    expect(read({ ...onePress, payment_records: [slip("rejected")] })).toMatchObject({ onForm: false, owesSlip: true, situation: "pay_again" });
    // The other way round the entry keeps its own page.
    expect(read({}, oneTap)).toMatchObject({ onForm: true, owesSlip: true });
    // The group stays back as long as the form event has not published it.
    expect(read({ ...onePress, event_pairing_groups: { group_no: 3, start_hole: 1, tee_time: null }, status: "paid" }).group).toBeNull();
  });

  it("waits for the results once the card is confirmed", () => {
    const playing = { event_entries: approved, event_pairing_groups: { group_no: 3, start_hole: 1, tee_time: "07:20:00" }, status: "checked_in" };
    const day = { event_date: "2027-01-10", pairing_published_at: "2027-01-09T00:00:00Z" };
    expect(read(playing, day).situation).toBe("playing");
    expect(read({ ...playing, verified_scores: [{ id: "card-1" }] }, day).situation).toBe("awaiting_results");
  });

  it("keeps the selection back until it is published, also when the reader is staff", () => {
    const chosen = { event_entries: approved, event_selections: { result: "selected" as const }, status: "checked_in" };
    expect(read(chosen).selection).toBeNull();
    expect(read(chosen, { selection_published_at: "2027-01-09T00:00:00Z" }).selection).toBe("selected");
    expect(read(chosen, { selection_enabled: false, selection_published_at: "2027-01-09T00:00:00Z" }).selection).toBeNull();
  });

  it("knows what is still ahead", () => {
    expect(read().ahead).toBe(true);
    expect(read({}, { event_date: "2027-01-10" }).ahead).toBe(true);
    expect(read({}, { event_date: "2027-01-09" }).ahead).toBe(false);
    expect(read({}, { archived_at: "2027-01-05T00:00:00Z" })).toMatchObject({ ahead: false, situation: "over" });
    expect(read({ status: "cancelled" }).ahead).toBe(false);
    // Turned down, or the event called off: the person has to hear it until the day has passed.
    expect(read({ event_entries: { review_reason: "ไม่ตรงเงื่อนไข", review_status: "rejected" }, status: "cancelled" })).toMatchObject({ ahead: true, reason: "ไม่ตรงเงื่อนไข" });
    expect(read({}, { status: "cancelled" }).ahead).toBe(true);
  });

  it("asks for a slip only where one can be sent", () => {
    expect(read().owesSlip).toBe(true);
    expect(read({}, { slip_with_entry: false }).owesSlip).toBe(false);
    expect(read({ payment_records: [slip("review")] }).owesSlip).toBe(false);
    expect(read({ payment_records: [slip("rejected")] }).owesSlip).toBe(true);
    expect(read({ status: "waitlist" }).owesSlip).toBe(false);
    expect(read({ event_entries: null, status: "pending_payment" }, oneTap).owesSlip).toBe(true);
    expect(read({ event_entries: null, status: "pending_payment" }, { ...oneTap, member_price: 0 }).owesSlip).toBe(false);
    // Played, not paid: until staff finish the event or put it away.
    const unpaid = (changes: Partial<EventRow>) => read({ event_entries: null, status: "pending_payment" }, { ...oneTap, event_date: "2027-01-09", ...changes }).owesSlip;
    expect(unpaid({ status: "closed" })).toBe(true);
    expect(unpaid({ status: "completed" })).toBe(false);
    expect(unpaid({ archived_at: "2027-01-10T00:00:00Z" })).toBe(false);
  });

  it("does not guess about money for staff who may not read payments", () => {
    expect(read({}, {}, false)).toMatchObject({ owesSlip: false, pay: "none", situation: "review" });
    expect(read({ event_entries: approved, status: "pending_payment" }, {}, false).owesSlip).toBe(true);
  });

  it("says which ranking the place is from", () => {
    const played = { event_entries: approved, gross_score: 78, overall_rank: 4, score_status: "published", status: "checked_in" };
    expect(read(played).score).toMatchObject({ gross: 78, rank: 4 });
    expect(read({ ...played, flight: "A" }).score).toMatchObject({ flight: "A", rank: 4 });
    expect(read().score).toBeNull();
    // Together, in flights on top of one ranking, and each division by itself.
    expect([read(played), read({ ...played, flight: "A" }), read({ ...played, flight: "ชาย" })].map(rankLabel)).toEqual(["อันดับ", "อันดับรวม", "อันดับในประเภท"]);
  });
});

describe("cancelling", () => {
  const cancel = (row: Partial<MyEventRow>, changes: Partial<EventRow> = {}) => read({ event_entries: approved, ...row }, changes).cancel;

  it("is up to the person until the club has their slip", () => {
    for (const status of ["pending_review", "pending_payment", "registered", "waitlist"]) {
      expect(cancel({ status })).toBe("self");
      expect(cancel({ payment_records: [slip("rejected")], status })).toBe("self");
      expect(cancel({ payment_records: [slip("review")], status })).toBe("ask");
      expect(cancel({ payment_records: [slip("rejected"), slip("approved", "2027-01-03T03:00:00+00:00")], status })).toBe("ask");
    }
    expect(cancel({ status: "payment_review" })).toBe("ask");
    expect(cancel({ status: "paid" })).toBe("ask");
  });

  it("follows the same rule where people sign up with one press", () => {
    expect(cancel({ event_entries: null, status: "pending_payment" }, oneTap)).toBe("self");
    expect(cancel({ event_entries: null, payment_records: [slip("review")], status: "payment_review" }, oneTap)).toBe("ask");
  });

  it("is over once the event stops taking sign-ups, or the person has come", () => {
    expect(cancel({}, { status: "closed" })).toBeNull();
    expect(cancel({}, { event_date: "2027-01-09" })).toBeNull();
    expect(cancel({ checked_in_at: "2027-01-10T01:00:00Z", status: "registered" }, { event_date: "2027-01-10" })).toBeNull();
    for (const status of ["cancelled", "no_show"]) expect(cancel({ payment_records: [slip("approved")], status })).toBeNull();
  });
});

describe("eventState", () => {
  it("shows the check and the money side by side while the club decides", () => {
    expect(eventState(read({ payment_records: [slip("review")] })).label).toBe("รอตรวจสิทธิ์ · ส่งสลิปแล้ว");
    expect(eventState(read({ payment_records: [slip("approved")] })).label).toBe("รอตรวจสิทธิ์ · ได้รับเงินแล้ว");
    expect(eventState(read({}, { slip_with_entry: false })).label).toBe("รอตรวจสิทธิ์");
    expect(eventState(read({ payment_records: [slip("review")], status: "waitlist" })).label).toBe("คิวสำรอง · ส่งสลิปแล้ว");
  });

  it("says what is wrong", () => {
    expect(eventState(read())).toEqual({ label: "รอชำระเงิน", tone: "warning" });
    expect(eventState(read({ payment_records: [slip("rejected")] })).label).toBe("สลิปไม่ผ่านการตรวจ");
    expect(eventState(read({ event_entries: { review_reason: "x", review_status: "returned" }, payment_records: [slip("review")] })).label).toBe("ส่งกลับให้แก้ไข · ส่งสลิปแล้ว");
    expect(eventState(read({ event_entries: { review_reason: "x", review_status: "rejected" }, status: "cancelled" }))).toEqual({ label: "ไม่รับสมัคร", tone: "danger" });
    expect(eventState(read({}, { status: "cancelled" })).label).toBe("กิจกรรมถูกยกเลิก");
  });

  it("uses the registration's own word once everything is settled", () => {
    const settled = { event_entries: approved, payment_records: [slip("approved")] };
    expect(eventState(read({ ...settled, status: "paid" }))).toEqual({ label: "ชำระเงินแล้ว", tone: "success" });
    expect(eventState(read({ ...settled, status: "payment_review", payment_records: [slip("review")] })).label).toBe("รอตรวจสลิป");
    expect(eventState(read({ ...settled, checked_in_at: "2027-01-20T00:00:00Z", status: "paid" })).label).toBe("เช็กอินแล้ว");
    expect(eventState(read({ status: "cancelled" })).label).toBe("ยกเลิก");
    expect(eventState(read({ ...settled, status: "checked_in" }, { competitions: [{ status: "published" }] })).label).toBe("ประกาศผลแล้ว");
    // A past outing nobody checked in at still reads as signed up, not as waiting for results.
    expect(eventState(read({ event_entries: null, status: "registered" }, { ...oneTap, event_date: "2026-12-01", member_price: 0 })).label).toBe("สมัครแล้ว");
    expect(eventState(read({}, { event_date: "2026-12-01" })).label).toBe("ผ่านไปแล้ว");
  });
});

describe("refundNote", () => {
  it("tells who gets money back", () => {
    const turnedDown = { event_entries: { review_reason: "x", review_status: "rejected" as const }, status: "cancelled" };
    expect(refundNote(read({ ...turnedDown, payment_records: [slip("approved")] }))).toBe("ชมรมจะคืนเงิน");
    expect(refundNote(read({ ...turnedDown, payment_records: [slip("refunded")] }))).toBe("คืนเงินแล้ว");
    expect(refundNote(read({ ...turnedDown }))).toBeNull();
    expect(refundNote(read({ payment_records: [slip("approved")] }, { status: "cancelled" }))).toBe("ชมรมจะคืนเงิน");
    expect(refundNote(read({ payment_records: [slip("review")], status: "waitlist" }, { event_date: "2027-01-05" }))).toBe("ชมรมจะคืนเงิน");
    expect(refundNote(read({ payment_records: [slip("review")] }))).toBeNull();
  });
});

describe("needsAction", () => {
  it("is a returned entry or a missing slip", () => {
    expect(needsAction(read())).toBe(true);
    expect(needsAction(read({ event_entries: { review_reason: "x", review_status: "returned" }, payment_records: [slip("review")] }))).toBe(true);
    expect(needsAction(read({ payment_records: [slip("review")] }))).toBe(false);
  });
});

describe("isOwnRegistration", () => {
  it("is true only for the member's own login", () => {
    expect(isOwnRegistration({ members: { user_id: "user-1" } }, "user-1")).toBe(true);
    expect(isOwnRegistration({ members: [{ user_id: "user-1" }] }, "user-1")).toBe(true);
    expect(isOwnRegistration({ members: { user_id: "user-1" } }, "user-2")).toBe(false);
  });

  it("is never true without a member, a login or a visitor", () => {
    expect(isOwnRegistration({ members: null }, "user-1")).toBe(false);
    expect(isOwnRegistration({ members: { user_id: null } }, null)).toBe(false);
    expect(isOwnRegistration({ members: { user_id: null } }, undefined)).toBe(false);
    expect(isOwnRegistration(null, "user-1")).toBe(false);
  });
});

describe("noticeLink", () => {
  it("takes the page the notice names", () => {
    expect(noticeLink({ event_id: "e", link: "/events/e/start-list", registration_id: "r" })).toBe("/events/e/start-list");
    expect(noticeLink({ link: "/member#todo" })).toBe("/member#todo");
  });

  it("finds the event of a notice without a link", () => {
    expect(noticeLink({ event_id: "e", registration_id: "r", trigger: "event_entry.return" })).toBe("/member/events/r");
    expect(noticeLink({ event_id: "e" })).toBe("/events/e");
    expect(noticeLink({ trigger: "x" })).toBeNull();
    expect(noticeLink(null)).toBeNull();
  });

  it("never leaves the app", () => {
    for (const link of ["https://elsewhere.example", "//elsewhere.example", "/\\elsewhere.example", "javascript:alert(1)"]) expect(noticeLink({ link })).toBeNull();
  });
});

describe("myEventLink", () => {
  it("names a competition a competition", () => {
    expect(myEventLink(read())).toEqual({ href: "/member/events/registration-1", label: "ดูรายละเอียดการแข่งขัน" });
    expect(myEventLink(read({}, { event_type: "golf_round" })).label).toBe("ดูรายละเอียดกิจกรรม");
  });
});
