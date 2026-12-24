import { describe, expect, it } from "vitest";

import { type CoachPayRow, type CoachPayRun, coachPayRunTotals, coachPayState, coachPayStateLabel, payMonthOver } from "./coach-pay";

const row = (over: Partial<CoachPayRow> = {}): CoachPayRow => ({
  amount: 3000,
  classes: 4,
  code: null,
  coachId: "c1",
  hours: 6,
  memberId: null,
  name: "ผู้สอน",
  planned: 0,
  rate: 500,
  ...over,
});

const run = (over: Partial<CoachPayRun> = {}): CoachPayRun => ({
  amount: 3000,
  approvedAt: "2026-12-01T03:00:00Z",
  approvedByName: "กรรมการ",
  classes: 4,
  coachId: "c1",
  hours: 6,
  paidByName: null,
  paidNote: null,
  paidOn: null,
  rate: 500,
  ...over,
});

describe("coachPayState", () => {
  it("waits for the month to end before approval", () => {
    expect(coachPayState(row(), undefined, false)).toBe("month-open");
    expect(coachPayState(row(), undefined, true)).toBe("to-approve");
  });

  it("needs a rate and something taught", () => {
    expect(coachPayState(row({ amount: null, rate: null }), undefined, true)).toBe("no-rate");
    expect(coachPayState(row({ amount: 0, classes: 0, hours: 0 }), undefined, true)).toBe("nothing");
  });

  it("knows an approval whose figures moved since", () => {
    expect(coachPayState(row(), run(), true)).toBe("approved");
    expect(coachPayState(row({ amount: 3750, classes: 5, hours: 7.5 }), run(), true)).toBe("changed");
    expect(coachPayState(row({ amount: 3600, rate: 600 }), run(), true)).toBe("changed");
  });

  it("a paid month stays paid whatever the figures say now", () => {
    expect(coachPayState(row({ amount: 9999 }), run({ paidOn: "2026-12-05" }), true)).toBe("paid");
    expect(coachPayStateLabel("paid")).toBe("จ่ายแล้ว");
  });
});

describe("coachPayRunTotals", () => {
  it("splits the month into paid, waiting and not yet approved", () => {
    const rows = [row(), row({ amount: 1500, coachId: "c2" }), row({ amount: 800, coachId: "c3" }), row({ amount: null, coachId: "c4", rate: null })];
    const runs = new Map([
      ["c1", run({ paidOn: "2026-12-05" })],
      ["c2", run({ amount: 1500, coachId: "c2" })],
    ]);
    expect(coachPayRunTotals(rows, runs)).toEqual({ paid: 3000, unapproved: 800, waiting: 1500 });
  });
});

describe("payMonthOver", () => {
  it("opens the day after the month ends", () => {
    expect(payMonthOver("2026-11", "2026-11-30")).toBe(false);
    expect(payMonthOver("2026-11", "2026-12-01")).toBe(true);
    expect(payMonthOver("2025-12", "2026-01-02")).toBe(true);
  });
});
