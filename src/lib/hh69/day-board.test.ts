import { describe, expect, it } from "vitest";

import { dayFree, dayParam, daySummary, sampleDay } from "./day-board";

describe("dayParam", () => {
  it("uses a real date and falls back to today", () => {
    expect(dayParam("2026-12-24", "2026-12-21")).toBe("2026-12-24");
    for (const value of [undefined, "", "24/12/2026", "2026-13-40"]) expect(dayParam(value, "2026-12-21")).toBe("2026-12-21");
  });
});

describe("daySummary", () => {
  it("counts who came, who did not and who still has to be ticked", () => {
    const [first, second] = sampleDay("2026-12-21", "staff");
    first.seats[0].status = "late";
    const at = (time: string) => Date.parse(`2026-12-21T${time}:00+07:00`);
    expect(daySummary([first, second], at("17:30"))).toEqual({ absent: 0, came: 1, classes: 2, learners: 3, waiting: 1 });
    expect(daySummary([first, second], at("16:00")).waiting).toBe(0);
    expect([dayFree(first), dayFree(second)]).toEqual([0, 1]);
  });
});

it("a learner's sample holds no other names", () => {
  const seats = sampleDay("2026-12-21", "student").flatMap((item) => item.seats);
  expect(seats.filter((seat) => seat.learner)).toHaveLength(1);
});
