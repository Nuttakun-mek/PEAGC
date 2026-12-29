import { describe, expect, it } from "vitest";

import { entryPile, eraseDays, mayTick, moneyWords, personMatches, readyToApprove, refundWarning } from "./workflow-entries";

describe("personMatches", () => {
  const person = ["นาย สมชาย ใจดี (ชาย)", "412345", "081-234-5678", "K7P2MX", null];

  it("finds a person by name, code, entry number or phone", () => {
    for (const typed of ["สมชาย", "ใจดี สมชาย", "4123", "k7p2", "0812345678", "234-5678", ""]) {
      expect(personMatches(typed, person), typed).toBe(true);
    }
  });

  it("needs every word, and never joins the digits of two numbers", () => {
    expect(personMatches("สมชาย ดีใจ", person)).toBe(false);
    expect(personMatches("345081", person)).toBe(false);
    expect(personMatches("99", person)).toBe(false);
  });
});

describe("entryPile", () => {
  it("puts an entry in one pile", () => {
    expect(entryPile({ review: "waiting", status: "pending_review" })).toBe("waiting");
    expect(entryPile({ review: "waiting", status: "waitlist" })).toBe("waiting");
    expect(entryPile({ review: "returned", status: "pending_review" })).toBe("returned");
    expect(entryPile({ review: "approved", status: "waitlist" })).toBe("approved");
    expect(entryPile({ review: "approved", status: "paid" })).toBe("approved");
    expect(entryPile({ review: "rejected", status: "cancelled" })).toBe("rejected");
    expect(entryPile({ review: "waiting", status: "cancelled" })).toBe("withdrawn");
    // Opened again on an event that no longer checks: nothing is waiting for staff.
    expect(entryPile({ review: "waiting", status: "registered" })).toBe("approved");
  });

  it("approves unseen only what matches the association", () => {
    expect(readyToApprove({ association: "ok", review: "waiting", status: "pending_review" })).toBe(true);
    expect(readyToApprove({ association: "name_differs", review: "waiting", status: "pending_review" })).toBe(false);
    expect(readyToApprove({ association: "ok", review: "returned", status: "pending_review" })).toBe(false);
  });

  it("lets staff tick what matches, and everybody while there is no list to compare with", () => {
    const tick = (association: Parameters<typeof mayTick>[0]["association"], review: "waiting" | "approved" = "waiting") => mayTick({ association, review, status: "pending_review" });
    expect([tick("ok"), tick("no_directory")]).toEqual([true, true]);
    expect([tick("code_differs"), tick("not_found"), tick(null), tick("ok", "approved")]).toEqual([false, false, false, false]);
  });
});

describe("eraseDays", () => {
  it("follows erase_event_entries: more than 7 days after for staff, more than 90 for the system", () => {
    expect(eraseDays("2027-01-10")).toEqual({ byStaff: "2027-01-18", due: "2027-04-11" });
  });
});

describe("the money of an entry", () => {
  const taken = { owes: false, stopped: false };
  const ended = { owes: false, stopped: true };

  it("is said beside the check, whatever the check says", () => {
    expect(moneyWords("review", taken)?.label).toBe("มีสลิปรอตรวจ");
    expect(moneyWords("approved", taken)?.tone).toBe("success");
    expect(moneyWords("none", { owes: true, stopped: false })?.label).toBe("ยังไม่ส่งสลิป");
  });

  it("has to go back once the entry has ended", () => {
    expect(moneyWords("approved", ended)?.label).toBe("ต้องคืนเงิน");
    expect(moneyWords("refunded", ended)?.label).toBe("คืนเงินแล้ว");
    expect(moneyWords("none", ended)).toBeNull();
    expect(moneyWords("rejected", ended)).toBeNull();
    expect(refundWarning("review")).toContain("ต้องคืนเงิน");
    expect(refundWarning("rejected")).toBeNull();
  });

  it("is left out where nobody has to pay: no fee, in the queue, or paying comes after the check", () => {
    expect(moneyWords("none", taken)).toBeNull();
    expect(moneyWords(null, taken)).toBeNull();
  });
});
