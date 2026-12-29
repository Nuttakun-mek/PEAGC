import { describe, expect, it } from "vitest";

import { byStart, matchesShortName, ownGroupView } from "./start-list-view";

describe("byStart", () => {
  it("orders by time, then hole, then number; groups without a time come last", () => {
    const group = (no: number, teeTime: string | null, startHole = 1) => ({ no, startHole, teeTime });
    const groups = [group(5, null), group(4, "07:08"), group(3, "07:00", 10), group(2, "07:08"), group(1, "07:00")];
    expect(groups.sort(byStart).map((item) => item.no)).toEqual([1, 3, 2, 4, 5]);
  });
});

describe("matchesShortName", () => {
  const name = "สมชาย จ. (ต้น)";

  it("finds part of a name or a nickname", () => {
    expect(["สม", " สมชาย ", "ต้น"].every((query) => matchesShortName(name, query))).toBe(true);
    expect(matchesShortName("Somchai J.", "somchai")).toBe(true);
    expect(matchesShortName(name, "วิชัย")).toBe(false);
  });

  it("finds the full name, although only the first letter of the surname is public", () => {
    expect(matchesShortName(name, "สมชาย ใจดี")).toBe(true);
    expect(matchesShortName(name, "สมชาย ใ")).toBe(true);
    expect(matchesShortName(name, "สมชาย ทองดี")).toBe(false);
    expect(matchesShortName("Somchai J.", "somchai jaidee")).toBe(true);
  });
});

describe("ownGroupView", () => {
  const today = "2027-01-10";
  const event = { entryMode: "form_public", eventDate: "2027-01-10", published: true, status: "closed" };
  const view = (change: Partial<typeof event> = {}, hasGroup = true) => ownGroupView({ ...event, ...change }, hasGroup, today);

  it("waits for publishing on events with a sign-up form", () => {
    expect(view()).toEqual({ list: true, upcoming: true });
    expect(view({ published: false })).toBeNull();
    expect(view({ entryMode: "form_members", published: false })).toBeNull();
  });

  it("shows the group at once where people sign up with one press, without the closed list", () => {
    expect(view({ entryMode: "member", published: false })).toEqual({ list: false, upcoming: true });
    expect(view({ entryMode: "member", published: false }, false)).toBeNull();
    expect(view({ entryMode: "member" })).toEqual({ list: true, upcoming: true });
  });

  it("keeps the group in the history of an archived event, whose public pages are closed", () => {
    expect(view({ status: "archived" })).toEqual({ list: false, upcoming: false });
    expect(view({ entryMode: "member", published: false, status: "archived" })).toEqual({ list: false, upcoming: false });
    expect(view({ status: "archived" }, false)).toBeNull();
  });

  it("shows nothing of a draft or a cancelled event", () => {
    expect([view({ status: "draft" }), view({ status: "cancelled" }), view({ entryMode: "member", status: "cancelled" })]).toEqual([null, null, null]);
  });

  it("says that somebody has no group only before the day is over", () => {
    expect(view({}, false)).toEqual({ list: true, upcoming: true });
    expect(view({ eventDate: "2027-01-09" }, false)).toBeNull();
    expect(view({ status: "completed" }, false)).toBeNull();
    expect(view({ eventDate: "2027-01-09", status: "completed" })).toEqual({ list: true, upcoming: false });
  });
});
