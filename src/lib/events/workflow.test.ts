import { describe, expect, it } from "vitest";

import { type WorkflowCounts, type WorkflowEvent, type WorkflowRow, eventWorkflow, workflowCounts } from "./workflow";

const ID = "e1";
const now = new Date("2027-01-08T10:00:00+07:00");
const onTheDay = new Date("2027-01-16T07:00:00+07:00");
const theDayAfter = new Date("2027-01-17T09:00:00+07:00");
const everybody = { canDecideMoney: true, canEdit: true, canRun: true, canTakeMoney: true };

const event = (values: Partial<WorkflowEvent> = {}): WorkflowEvent => ({
  archivedAt: null,
  capacity: 40,
  competition: { status: "active" },
  courseTeeId: "tee",
  entryCloseAt: "2027-01-12T18:00:00+07:00",
  entryMode: "form_public",
  entryOpenAt: null,
  entrySlug: "selection-jan-2027",
  eventDate: "2027-01-16",
  eventType: "tournament",
  id: ID,
  memberPrice: 1200,
  pairingPublishedAt: null,
  requireAssociation: true,
  selectionEnabled: false,
  selectionPublishedAt: null,
  slipWithEntry: true,
  status: "open",
  ...values,
});
const counts = (values: Partial<WorkflowCounts> = {}): WorkflowCounts => ({
  cards: 0,
  checkedIn: 0,
  field: 0,
  groups: 0,
  refunds: 0,
  returned: 0,
  seats: 0,
  slips: 0,
  ungrouped: 0,
  unpaid: 0,
  waiting: 0,
  waitlist: 0,
  ...values,
});
const step = (key: string, ...args: Parameters<typeof eventWorkflow>) => eventWorkflow(...args).steps.find((item) => item.key === key);

describe("workflowCounts", () => {
  const row = (status: string, values: Partial<WorkflowRow> = {}): WorkflowRow => ({ checkedIn: false, grouped: false, payment: "none", review: "approved", status, ...values });
  it("counts people, money and checks from the registrations", () => {
    const rows = [
      row("pending_review", { payment: "review", review: "waiting" }),
      row("pending_review", { payment: "rejected", review: "waiting" }),
      row("pending_review", { payment: "approved", review: "returned" }),
      row("payment_review", { payment: "review" }),
      row("pending_payment"),
      row("paid", { checkedIn: true, grouped: true, payment: "approved" }),
      row("waitlist", { payment: "review", review: "waiting" }),
      row("cancelled", { payment: "approved", review: "rejected" }),
      row("cancelled"),
      row("no_show", { payment: "approved" }),
    ];
    expect(workflowCounts(event(), rows, { cards: 1, groups: 2 }, now)).toEqual({
      cards: 1,
      checkedIn: 1,
      field: 3,
      groups: 2,
      refunds: 1,
      returned: 1,
      seats: 6,
      slips: 3,
      ungrouped: 2,
      unpaid: 2,
      waiting: 3,
      waitlist: 1,
    });
  });
  it("moves a slip from checking to giving back once the day has passed for somebody still in the queue", () => {
    const queued = [row("waitlist", { payment: "review" })];
    expect(workflowCounts(event(), queued, { cards: 0, groups: 0 }, onTheDay)).toMatchObject({ refunds: 0, slips: 1 });
    expect(workflowCounts(event(), queued, { cards: 0, groups: 0 }, theDayAfter)).toMatchObject({ refunds: 1, slips: 0 });
  });
  it("gives everybody's money back when the event is cancelled, also on one-press events", () => {
    const rows = [row("paid", { payment: null, review: null }), row("payment_review", { payment: null, review: null }), row("pending_payment", { payment: null, review: null })];
    expect(workflowCounts(event({ entryMode: "member", status: "cancelled" }), rows, { cards: 0, groups: 0 }).refunds).toBe(2);
  });
});

describe("steps", () => {
  it("leaves out what the event does not have", () => {
    const keys = (values: Partial<WorkflowEvent>) => eventWorkflow(event(values), counts(), everybody, now).steps.map((item) => item.key);
    expect(keys({})).toEqual(["setup", "signup", "review", "pay", "pairing", "checkin", "scores", "results"]);
    expect(keys({ memberPrice: 0, requireAssociation: false })).toEqual(["setup", "signup", "pairing", "checkin", "scores", "results"]);
    expect(keys({ competition: null, entryMode: "member", eventType: "golf_round", memberPrice: 0 })).toEqual(["setup", "signup", "pairing", "checkin"]);
    expect(keys({ competition: null, entryMode: "member", eventType: "training", memberPrice: 0 })).toEqual(["setup", "signup", "checkin"]);
  });

  it("says each state in numbers", () => {
    const busy = counts({ field: 10, groups: 2, seats: 13, slips: 4, ungrouped: 4, unpaid: 5, waiting: 3 });
    expect(step("signup", event(), busy, everybody, now)).toMatchObject({ detail: "รับแล้ว 13/40 คน", state: "now" });
    expect(step("review", event(), busy, everybody, now)).toMatchObject({ detail: "รอตรวจ 3 ใบ", href: `/admin/events/${ID}/entries`, state: "attention" });
    expect(step("pay", event(), busy, everybody, now)).toMatchObject({ detail: "รอตรวจสลิป 4 · ค้างชำระ 5 คน", href: `/admin/payments?event=${ID}&stage=awaiting_review`, state: "attention" });
    expect(step("pay", event(), counts({ seats: 5, unpaid: 5 }), { ...everybody, canDecideMoney: false }, now)).toMatchObject({
      detail: "ค้างชำระ 5 คน",
      href: `/admin/events/${ID}?view=unpaid#participants`,
      state: "now",
    });
    expect(step("pairing", event(), busy, everybody, now)).toMatchObject({ detail: "ยังไม่มีก๊วน 4 คน", state: "attention" });
    expect(step("checkin", event(), counts({ checkedIn: 4, field: 10 }), everybody, onTheDay)).toMatchObject({ detail: "มาแล้ว 4/10 คน", state: "now" });
    expect(step("scores", event(), counts({ cards: 6, field: 10 }), everybody, onTheDay)).toMatchObject({ detail: "ยืนยันแล้ว 6/10 ใบ", state: "now" });
    expect(step("results", event(), counts({ cards: 10, field: 10 }), everybody, onTheDay)).toMatchObject({ detail: "พร้อมประกาศ", state: "now" });
    expect(step("results", event({ competition: { status: "published" }, selectionEnabled: true }), counts(), everybody, theDayAfter)).toMatchObject({ detail: "ยังไม่ประกาศผลคัดตัว" });
  });
});

describe("the next thing to do", () => {
  const next = (values: Partial<WorkflowEvent>, numbers: Partial<WorkflowCounts> = {}, when = now, viewer: Partial<typeof everybody> = {}) =>
    eventWorkflow(event(values), counts(numbers), { ...everybody, ...viewer }, when).next;

  it("opens a finished draft with one press", () => {
    expect(next({ status: "draft" })).toMatchObject({ action: { label: "เปิดรับสมัคร", status: "open" }, step: "signup" });
    expect(next({ entryOpenAt: "2027-01-09T09:00:00+07:00", status: "draft" }).detail).toContain("9 ม.ค.");
    expect(next({ status: "draft" }, {}, now, { canEdit: false })).toMatchObject({ action: null, title: "ยังเป็นฉบับร่าง" });
  });

  it("asks for the account before a fee can be collected", () => {
    expect(next({ status: "draft" }, {}, now, { canTakeMoney: false })).toMatchObject({ action: { href: "/admin/payments/settings", label: "ตั้งบัญชีรับเงิน" }, title: "ยังไม่ตั้งบัญชีรับเงิน" });
    expect(next({ memberPrice: 0, status: "draft" }, {}, now, { canTakeMoney: false }).action).toMatchObject({ status: "open" });
    expect(next({ entrySlug: null, status: "draft" }).action).toMatchObject({ href: `/admin/events?edit=${ID}` });
  });

  it("puts waiting people before sharing the link", () => {
    expect(next({}, { seats: 3, waiting: 3 })).toMatchObject({ action: { href: `/admin/events/${ID}/entries`, label: "ตรวจใบสมัคร" }, title: "ตรวจใบสมัคร 3 ใบ" });
    expect(next({}, { seats: 3, slips: 2 })).toMatchObject({ action: { href: `/admin/payments?event=${ID}&stage=awaiting_review` }, title: "ตรวจสลิป 2 คน" });
    expect(next({}, { seats: 3, slips: 2 }, now, { canDecideMoney: false })).toMatchObject({ action: { copy: "/apply/selection-jan-2027" } });
    expect(next({ entryMode: "member" })).toMatchObject({ action: { copy: `/events/${ID}` }, title: "ส่งลิงก์ให้ผู้สมัคร" });
    expect(next({ entryOpenAt: "2027-01-09T09:00:00+07:00" })).toMatchObject({ action: null, step: "signup" });
  });

  it("walks from closing the sign-up to the day", () => {
    const closed = { status: "closed" };
    expect(next(closed, { field: 10, seats: 10, ungrouped: 10, unpaid: 2 }).title).toBe("ตามค่าสมัคร 2 คน");
    expect(next(closed, { field: 10, seats: 10, ungrouped: 10 }).title).toBe("จัดก๊วนให้ 10 คน");
    expect(next(closed, { field: 10, groups: 3, seats: 10 }).title).toBe("ประกาศก๊วนและเวลาออกตัว");
    const drawn = { ...closed, pairingPublishedAt: "2027-01-08T09:00:00Z" };
    expect(next({ ...drawn, competition: null }, { field: 10, groups: 3, seats: 10 }).title).toBe("ตั้งกติกาการแข่งขัน");
    expect(next(drawn, { field: 10, groups: 3, seats: 10 })).toMatchObject({ action: null, title: "พร้อมแล้ว รอวันงาน ส. 16 ม.ค. 70" });
    expect(next(closed)).toMatchObject({ action: null, title: "ยังไม่มีผู้เล่น" });
  });

  it("follows the day: check-in, scores, results, finish", () => {
    const day = { pairingPublishedAt: "2027-01-14T09:00:00Z", status: "closed" };
    const field = { field: 10, groups: 3, seats: 10 };
    expect(next(day, { ...field, checkedIn: 4 }, onTheDay)).toMatchObject({ action: { href: "#participants" }, detail: "มาแล้ว 4/10 คน" });
    expect(next(day, { ...field, checkedIn: 9, ungrouped: 1 }, onTheDay).title).toBe("จัดก๊วนให้ 1 คน");
    expect(next(day, { ...field, cards: 2, checkedIn: 9 }, onTheDay).title).toBe("ติดตามสกอร์");
    expect(next(day, { ...field, cards: 9, checkedIn: 10 }, theDayAfter).title).toBe("ยืนยันการ์ดที่เหลือ 1 ใบ");
    expect(next(day, { ...field, cards: 10, checkedIn: 10 }, onTheDay).title).toBe("ประกาศผลการแข่งขัน");
    const published = { ...day, competition: { status: "published" } };
    expect(next({ ...published, selectionEnabled: true }, field, theDayAfter).title).toBe("ประกาศผลคัดตัว");
    expect(next(published, { ...field, refunds: 1 }, theDayAfter).title).toBe("คืนเงิน 1 คน");
    expect(next(published, field, theDayAfter).action).toMatchObject({ status: "completed" });
    expect(next({ ...published, status: "completed" }, field, theDayAfter)).toMatchObject({ action: null, title: "เสร็จสิ้นแล้ว" });
  });

  it("stops at a cancelled or archived event, but not before the money is back", () => {
    expect(next({ status: "cancelled" }, { refunds: 4 })).toMatchObject({ action: { href: `/admin/payments?event=${ID}&stage=refund_due` }, title: "ยกเลิกแล้ว ต้องคืนเงิน 4 คน" });
    expect(next({ status: "cancelled" })).toMatchObject({ action: null, title: "กิจกรรมถูกยกเลิก" });
    expect(next({ archivedAt: "2027-01-01T00:00:00Z", status: "archived" })).toMatchObject({ action: null, title: "เก็บถาวรแล้ว" });
  });
});
