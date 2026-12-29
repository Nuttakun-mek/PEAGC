import { describe, expect, it } from "vitest";

import { entryFieldsProblem, entryProblem, entryProblemFromDb, settleField } from "./answer";
import { type EntryDraft, entryDraftKey, entryFormSteps, entryStepOfField, furthestEntryStep, readEntryDraft, resumeEntryStep } from "./form-steps";
import { checkEntryValues, emptyEntryValues, fieldFromDbDetail, readEntryValues, tidyEntryPhone, tidyEntryRef } from "./input";
import { entryMessages, parseSelectionSlots, usesEntryForm } from "./labels";
import { entryNow } from "./now";
import { type EntryProgress, type EntrySituation, entryFull, entryOwesMoney, entryPaymentState, entrySectionOrder, entrySituation, entrySteps, entryWindow, entryWithdrawal } from "./state";

describe("entryWindow", () => {
  const event = { entryCloseAt: "2027-01-20T10:00:00Z", entryOpenAt: "2027-01-10T01:00:00Z", eventDate: "2027-01-31", status: "open" };

  it("opens and closes at the set times", () => {
    expect(entryWindow(event, new Date("2027-01-10T00:59:59Z"))).toBe("not_yet");
    expect(entryWindow(event, new Date("2027-01-10T01:00:00Z"))).toBe("open");
    expect(entryWindow(event, new Date("2027-01-20T09:59:59Z"))).toBe("open");
    expect(entryWindow(event, new Date("2027-01-20T10:00:00Z"))).toBe("closed");
  });

  it("needs the event to be open, and ends with the day in Thailand", () => {
    const free = { ...event, entryCloseAt: null, entryOpenAt: null };
    expect(entryWindow({ ...free, status: "draft" }, new Date("2027-01-12T00:00:00Z"))).toBe("closed");
    expect(entryWindow({ ...free, status: "closed" }, new Date("2027-01-12T00:00:00Z"))).toBe("closed");
    expect(entryWindow(free, new Date("2027-01-31T16:59:00Z"))).toBe("open"); // 23:59 in Bangkok
    expect(entryWindow(free, new Date("2027-01-31T17:00:00Z"))).toBe("closed");
  });
});

describe("entrySteps", () => {
  const start: EntryProgress = {
    cardVerified: false,
    checkedIn: false,
    hasFee: true,
    inPublishedDraw: false,
    needsReview: true,
    registrationStatus: "pending_review",
    resultsPublished: false,
    reviewStatus: "waiting",
  };
  const line = (progress: Partial<EntryProgress>) => entrySteps({ ...start, ...progress }).map((step) => `${step.key}:${step.state}`);

  it("moves one step at a time from the check to the result", () => {
    expect(line({})).toEqual(["apply:done", "review:current", "pay:waiting", "draw:waiting", "play:waiting", "result:waiting"]);
    expect(line({ registrationStatus: "pending_payment", reviewStatus: "approved" })[2]).toBe("pay:current");
    expect(line({ registrationStatus: "payment_review", reviewStatus: "approved" })[2]).toBe("pay:current");
    expect(line({ registrationStatus: "paid", reviewStatus: "approved" }).slice(2, 4)).toEqual(["pay:done", "draw:current"]);
    expect(line({ inPublishedDraw: true, registrationStatus: "paid", reviewStatus: "approved" })[4]).toBe("play:current");
    expect(line({ cardVerified: true, registrationStatus: "checked_in", reviewStatus: "approved" })[5]).toBe("result:current");
    expect(line({ cardVerified: true, registrationStatus: "checked_in", resultsPublished: true, reviewStatus: "approved" }).every((step) => step.endsWith("done"))).toBe(true);
  });

  it("shows a sent-back or turned-down entry as a problem", () => {
    expect(line({ reviewStatus: "returned" })[1]).toBe("review:problem");
    expect(line({ registrationStatus: "cancelled", reviewStatus: "rejected" })).toEqual(["apply:done", "review:waiting", "pay:waiting", "draw:waiting", "play:waiting", "result:waiting"]);
  });

  it("leaves out the check and the payment when the event has none", () => {
    expect(line({ hasFee: false, needsReview: false, registrationStatus: "registered", reviewStatus: "approved" })).toEqual([
      "apply:done",
      "draw:current",
      "play:waiting",
      "result:waiting",
    ]);
  });
});

describe("entrySteps with the slip on the form", () => {
  const sent: EntryProgress = {
    cardVerified: false,
    checkedIn: false,
    hasFee: true,
    inPublishedDraw: false,
    needsReview: true,
    payment: "review",
    registrationStatus: "pending_review",
    resultsPublished: false,
    reviewStatus: "waiting",
    slipWithEntry: true,
  };
  const line = (progress: Partial<EntryProgress>) => entrySteps({ ...sent, ...progress }).map((step) => `${step.key}:${step.state}`);

  it("checks the person and the money in one step", () => {
    expect(line({})).toEqual(["apply:done", "review:current", "draw:waiting", "play:waiting", "result:waiting"]);
    expect(entrySteps(sent)[1].label).toBe("ตรวจสอบ");
    expect(line({ registrationStatus: "payment_review", reviewStatus: "approved" })[1]).toBe("review:current");
    expect(line({ payment: "approved", registrationStatus: "paid", reviewStatus: "approved" })).toEqual(["apply:done", "review:done", "draw:current", "play:waiting", "result:waiting"]);
  });

  it("asks for money only while it is missing", () => {
    expect(line({ payment: "rejected" })).toEqual(["apply:done", "pay:problem", "review:waiting", "draw:waiting", "play:waiting", "result:waiting"]);
    expect(line({ payment: "none", registrationStatus: "pending_payment", reviewStatus: "approved" })[1]).toBe("pay:current");
    expect(line({ payment: "none", reviewStatus: "returned" })[1]).toBe("review:problem");
    expect(line({ payment: "none", registrationStatus: "waitlist" })[1]).toBe("review:current");
  });

  it("ends with the results, also for a card that was never completed", () => {
    expect(line({ payment: "approved", registrationStatus: "checked_in", resultsPublished: true, reviewStatus: "approved" }).every((step) => step.endsWith("done"))).toBe(true);
  });
});

describe("the money of an entry", () => {
  it("counts an accepted or waiting slip before an older refusal", () => {
    expect(entryPaymentState([])).toBe("none");
    expect(entryPaymentState(["review", "rejected"])).toBe("review");
    expect(entryPaymentState(["rejected", "approved"])).toBe("approved");
    expect(entryPaymentState(["refunded", "rejected"])).toBe("refunded");
  });

  it("is owed only by somebody with a place", () => {
    const owes = (status: string, extra: Partial<EntryProgress> = {}) => entryOwesMoney({ hasFee: true, payment: "none", registrationStatus: status, slipWithEntry: true, ...extra });
    expect(["pending_review", "pending_payment", "payment_review"].map((status) => owes(status))).toEqual([true, true, true]);
    expect(["waitlist", "paid", "cancelled", "checked_in"].map((status) => owes(status))).toEqual([false, false, false, false]);
    expect(owes("pending_review", { slipWithEntry: false })).toBe(false);
    expect(owes("pending_payment", { payment: "review" })).toBe(false);
    expect(owes("pending_payment", { hasFee: false })).toBe(false);
  });
});

describe("entrySituation", () => {
  const day = "2027-01-31";
  const before = new Date("2027-01-15T03:00:00Z");
  const onTheDay = new Date("2027-01-31T01:00:00Z");
  const after = new Date("2027-02-02T03:00:00Z");
  const base = {
    cardVerified: false,
    checkedIn: false,
    eventDate: day,
    eventStatus: "open",
    hasFee: true,
    inPublishedDraw: false,
    needsReview: true,
    payment: "review" as const,
    registrationStatus: "pending_review",
    resultsPublished: false,
    reviewStatus: "waiting" as const,
    slipWithEntry: true,
  };
  const at = (now: Date, change: Partial<Parameters<typeof entrySituation>[0]> = {}) => entrySituation({ ...base, ...change }, now);
  const paid = { payment: "approved" as const, registrationStatus: "paid", reviewStatus: "approved" as const };

  it("follows an entry from the check to the results", () => {
    expect(at(before)).toBe("review");
    expect(at(before, { payment: "rejected" })).toBe("pay_again");
    expect(at(before, { payment: "none", registrationStatus: "pending_payment", reviewStatus: "approved" })).toBe("pay");
    expect(at(before, { registrationStatus: "payment_review", reviewStatus: "approved" })).toBe("slip_review");
    expect(at(before, paid)).toBe("draw");
    expect(at(before, { ...paid, inPublishedDraw: true })).toBe("ready");
    expect(at(onTheDay, { ...paid, inPublishedDraw: true })).toBe("playing");
    expect(at(onTheDay, { ...paid, cardVerified: true, inPublishedDraw: true, registrationStatus: "checked_in" })).toBe("awaiting_results");
    expect(at(after, { ...paid, inPublishedDraw: true })).toBe("awaiting_results");
    expect(at(after, { ...paid, registrationStatus: "checked_in", resultsPublished: true })).toBe("results");
  });

  it("names what stopped it", () => {
    expect(at(before, { reviewStatus: "returned" })).toBe("returned");
    expect(at(before, { registrationStatus: "waitlist", reviewStatus: "returned" })).toBe("returned");
    expect(at(before, { registrationStatus: "waitlist" })).toBe("waitlist");
    expect(at(before, { registrationStatus: "cancelled", reviewStatus: "rejected" })).toBe("rejected");
    expect(at(before, { registrationStatus: "cancelled" })).toBe("withdrawn");
    expect(at(before, { eventStatus: "cancelled" })).toBe("event_cancelled");
    expect(at(after, { registrationStatus: "no_show" })).toBe("no_show");
    expect(at(after)).toBe("over");
    // Not chosen for the round, so its results are not this person's.
    expect(at(after, { registrationStatus: "waitlist", resultsPublished: true })).toBe("over");
  });

  it("says who can take the entry back", () => {
    const back = (situation: EntrySituation, registrationStatus: string, payment: EntryProgress["payment"]) => entryWithdrawal(situation, { payment, registrationStatus });
    expect(back("review", "pending_review", "none")).toBe("self");
    expect(back("draw", "registered", "none")).toBe("self");
    expect(back("pay_again", "pending_payment", "rejected")).toBe("self");
    expect(back("review", "pending_review", "review")).toBe("ask");
    expect(back("draw", "paid", "approved")).toBe("ask");
    expect(back("withdrawn", "cancelled", "none")).toBeNull();
    expect(back("playing", "checked_in", "approved")).toBeNull();
  });

  it("puts what is needed next on top, and never drops a section", () => {
    const situations: EntrySituation[] = ["pay", "ready", "playing", "results"];
    expect(situations.map((situation) => entrySectionOrder(situation)[0])).toEqual(["payment", "group", "scorecard", "result"]);
    for (const situation of situations) expect([...entrySectionOrder(situation)].sort()).toEqual(["group", "membership", "payment", "result", "scorecard"]);
  });

  it("has words for every situation", () => {
    const entry = { cardVerified: false, checkedIn: false, fee: 500, payment: "none" as const, queuePlace: 3, ref: "ABC234" };
    expect(entryNow("waitlist", entry).title).toBe("คิวสำรอง ลำดับที่ 3");
    expect(entryNow("pay", entry).title).toBe("ชำระค่าสมัคร 500 บาท");
    expect(entryNow("review", { ...entry, payment: "review" }).body).toContain("ตรวจสิทธิ์และยอดเงิน");
    expect(entryNow("review", entry).body).not.toContain("ยอดเงิน");
    expect(entryNow("playing", entry).body).toContain("ABC234");
    expect(entryNow("playing", { ...entry, checkedIn: true }).body).toContain("การ์ดสกอร์");
  });
});

describe("entryFull", () => {
  it("is full at the capacity, and never without one", () => {
    expect([entryFull({ capacity: 2, seats: 1 }), entryFull({ capacity: 2, seats: 2 }), entryFull({ capacity: null, seats: 99 }), entryFull({ capacity: 0, seats: 1 })]).toEqual([false, true, false, false]);
  });
});

describe("the steps of the form", () => {
  it("leaves out what the event does not have", () => {
    expect(entryFormSteps({ hasPay: true, hasTerms: true })).toEqual(["person", "terms", "pay", "confirm"]);
    expect(entryFormSteps({ hasPay: false, hasTerms: false })).toEqual(["person", "confirm"]);
    expect([entryStepOfField("phone"), entryStepOfField("terms"), entryStepOfField("payerName")]).toEqual(["person", "terms", "pay"]);
  });

  it("comes back to the furthest step that is still in order", () => {
    const steps = entryFormSteps({ hasPay: true, hasTerms: true });
    const done = { person: true, terms: true };
    expect(resumeEntryStep(steps, "pay", done)).toBe("pay");
    expect(resumeEntryStep(steps, "pay", { ...done, person: false })).toBe("person");
    // The announcement changed while they were away.
    expect(resumeEntryStep(steps, "pay", { ...done, terms: false })).toBe("terms");
    expect(resumeEntryStep(steps, "terms", { ...done, terms: false })).toBe("terms");
    // The event was full, a place came free: now there is money to send.
    expect(resumeEntryStep(steps, "confirm", done)).toBe("pay");
    // The payment step is gone.
    expect(resumeEntryStep(["person", "confirm"], "pay", done)).toBe("person");
  });

  it("remembers the furthest step, but no slip", () => {
    const steps = entryFormSteps({ hasPay: true, hasTerms: true });
    expect(furthestEntryStep(steps, "person", "terms")).toBe("terms");
    expect(furthestEntryStep(steps, "pay", "person")).toBe("pay");
    expect(furthestEntryStep(steps, "pay", "confirm")).toBe("pay");
    expect(furthestEntryStep(["person", "confirm"], "person", "confirm")).toBe("confirm");
  });

  it("reads whatever the browser kept", () => {
    const empty: EntryDraft = { pay: { payerName: "", transferredDate: "", transferredTime: "" }, step: "person", termsVersion: null, values: {} };
    expect([null, "", "not json", "[]", "7"].map(readEntryDraft)).toEqual(Array(5).fill(empty));
    const draft: EntryDraft = { pay: { payerName: "ก ข", transferredDate: "2027-01-02", transferredTime: "08:30" }, step: "pay", termsVersion: 3, values: { phone: "0812345678" } };
    expect(readEntryDraft(JSON.stringify(draft))).toEqual(draft);
    expect(readEntryDraft(JSON.stringify({ step: "toString", termsVersion: "3", values: { first_name: 5, other: "x" } }))).toEqual(empty);
  });

  it("keeps a member's draft apart from the next person's", () => {
    expect(entryDraftKey("e1", null)).not.toBe(entryDraftKey("e1", "u1"));
  });
});

describe("answers of the form", () => {
  it("names the wrong fields, and lets go of one at a time", () => {
    expect(entryFieldsProblem({})).toBeNull();
    expect(entryFieldsProblem({ phone: "กรอกเบอร์โทร" })?.message).toBe("กรอกเบอร์โทร");
    const problem = entryFieldsProblem({ phone: "ก", slip: "ข" });
    expect(problem?.message).toBe("ตรวจข้อมูล 2 ช่อง: เบอร์โทร, สลิปโอนเงิน");
    expect(settleField(problem, "phone")?.message).toBe("ข");
    expect(settleField(settleField(problem, "phone"), "slip")).toBeNull();
    expect(settleField(entryProblem("entry-network"), "phone")).toBeNull();
  });

  it("puts a refusal of the database where the entrant can act on it", () => {
    expect(entryProblemFromDb({ details: "division", message: "INVALID" }).errors).toEqual({ division: "เลือกประเภทที่สมัคร" });
    expect(entryProblemFromDb({ message: "ALREADY_REGISTERED" }).help).toBe("lookup");
    expect(entryProblemFromDb({ message: "TOO_MANY" }).errors?.phone).toBe(entryMessages["entry-too-many"]);
    expect(entryProblemFromDb({ message: "TERMS_CHANGED" }).errors?.terms).toBe(entryMessages["terms-changed"]);
    // They may have paid by then.
    expect(entryProblemFromDb({ message: "EVENT_CLOSED" }).message).toMatch(/^ปิดรับสมัครแล้ว .*โอนเงินไปแล้ว ติดต่อเจ้าหน้าที่/);
  });
});

describe("the entry form", () => {
  const form = (values: Record<string, string>) => ({ get: (key: string) => values[key] ?? null });
  const good = { association_code: "A-1", division: "ชาย", employee_code: " 50 1234 ", first_name: "สมชาย", last_name: " ใจ  ดี ", phone: "081-234 5678" };

  it("tidies what people type", () => {
    expect(readEntryValues(form({ ...good, handicap: "๑๘,๔" }))).toMatchObject({ employee_code: "501234", handicap: "18.4", last_name: "ใจ ดี", phone: "0812345678" });
    expect(readEntryValues(form({ handicap: "+2", phone: "+66 81 234 5678" }))).toMatchObject({ handicap: "-2", phone: "0812345678" });
  });

  it("gives each wrong field its own message", () => {
    const event = { divisions: ["ชาย", "หญิง"], requireAssociation: true };
    expect(checkEntryValues(readEntryValues(form(good)), event)).toEqual({});
    const errors = checkEntryValues(readEntryValues(form({ ...good, association_code: "", division: "อาวุโส", handicap: "60", phone: "123" })), event, { termsAccepted: false });
    expect(Object.keys(errors).sort()).toEqual(["association_code", "division", "handicap", "phone", "terms"]);
    expect(checkEntryValues(readEntryValues(form({ ...good, association_code: "", division: "" })), { divisions: [], requireAssociation: false })).toEqual({});
  });

  it("lists the wrong fields in page order, so the first one gets the cursor", () => {
    const event = { divisions: ["ชาย", "หญิง"], requireAssociation: true };
    expect(Object.keys(checkEntryValues(emptyEntryValues, event))).toEqual(["employee_code", "first_name", "last_name", "phone", "association_code", "division"]);
  });

  it("reads a number and a phone however they were written down", () => {
    expect([" abc 234", "ABC-234", "abc๒๓๔"].map(tidyEntryRef)).toEqual(["ABC234", "ABC234", "ABC234"]);
    expect(["081-234 5678", "+66812345678", "66 81 234 5678", "๐๘๑๒๓๔๕๖๗๘"].map(tidyEntryPhone)).toEqual(Array(4).fill("0812345678"));
  });

  it("maps a database refusal to its field", () => {
    expect(fieldFromDbDetail("phone")).toBe("phone");
    expect(fieldFromDbDetail("something")).toBeNull();
  });
});

describe("labels", () => {
  it("knows which events use the form", () => {
    expect(["member", "form_members", "form_public", null].map(usesEntryForm)).toEqual([false, true, true, false]);
  });

  it("reads the selection quota defensively", () => {
    expect(parseSelectionSlots({ ชาย: { main: 6, reserve: 2 }, หญิง: { main: "x" } })).toEqual({ ชาย: { main: 6, reserve: 2 }, หญิง: { main: 0, reserve: 0 } });
    expect(parseSelectionSlots(null)).toEqual({});
  });
});
