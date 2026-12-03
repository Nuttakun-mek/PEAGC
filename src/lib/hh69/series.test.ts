import { describe, expect, it } from "vitest";

import {
  hh69BangkokWeekday,
  hh69IsDate,
  hh69OrderRounds,
  hh69ParseSkipDates,
  hh69RoundSessions,
  hh69RoundSkipped,
  hh69Schedule,
  hh69SeriesSessions,
  hh69SeriesSummary,
  hh69SessionDateList,
  hh69SessionsText,
} from "./series";

// Tuesday 5 Jan 2027, 16:30–17:30 Bangkok
const tuesday = { ends_at: "2027-01-05T10:30:00.000Z", starts_at: "2027-01-05T09:30:00.000Z" };
// Monday 4 Jan 2027, 16:30–17:30 Bangkok
const monday = { ends_at: "2027-01-04T10:30:00.000Z", starts_at: "2027-01-04T09:30:00.000Z" };

describe("hh69SeriesSessions", () => {
  it("repeats the same weekday and time every week", () => {
    const sessions = hh69SeriesSessions(monday, 3);
    expect(sessions.map((s) => s.date)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18"]);
    expect(sessions.map((s) => s.index)).toEqual([1, 2, 3]);
    expect(sessions[2].endsAt).toBe("2027-01-18T10:30:00.000Z");
  });

  it("runs 10 sessions over 10 weeks: one group, not 10 bookings", () => {
    const sessions = hh69RoundSessions(monday, { session_count: 10, skip_dates: [] });
    expect(sessions).toHaveLength(10);
    expect(sessions[9].date).toBe("2027-03-08");
    expect(new Set(sessions.map((s) => hh69BangkokWeekday(s.startsAt)))).toEqual(new Set([1]));
  });

  it("skips holidays and extends the group by a week", () => {
    const sessions = hh69SeriesSessions(tuesday, 3, ["2027-01-12"]);
    expect(sessions.map((s) => s.date)).toEqual(["2027-01-05", "2027-01-19", "2027-01-26"]);
  });

  it("uses the Bangkok date for early-morning classes", () => {
    // 06:00 Bangkok on 6 Jan = 23:00 UTC on 5 Jan
    const sessions = hh69SeriesSessions({ ends_at: "2027-01-06T00:00:00.000Z", starts_at: "2027-01-05T23:00:00.000Z" }, 2);
    expect(sessions.map((s) => s.date)).toEqual(["2027-01-06", "2027-01-13"]);
  });

  it("returns nothing for a group with a broken time instead of looping", () => {
    expect(hh69SeriesSessions({ ends_at: "x", starts_at: "y" }, 8)).toEqual([]);
  });
});

describe("hh69RoundSkipped", () => {
  it("lists only the holidays that fell on this group", () => {
    // 12 Jan is a Tuesday (the group's weekday); 13 Jan is not.
    expect(hh69RoundSkipped(tuesday, { session_count: 3, skip_dates: ["2027-01-12", "2027-01-13"] })).toEqual(["2027-01-12"]);
  });
});

describe("hh69Schedule", () => {
  it("gives a cohort read before the migration 10 sessions and no holidays", () => {
    expect(hh69Schedule({})).toEqual({ session_count: 10, skip_dates: [] });
    expect(hh69Schedule(null).session_count).toBe(10);
  });

  it("keeps a valid schedule and drops bad or repeated holiday dates", () => {
    expect(hh69Schedule({ session_count: 6, skip_dates: ["2027-04-14", "bad", "2027-04-13", 5, "2027-04-13"] })).toEqual({
      session_count: 6,
      skip_dates: ["2027-04-13", "2027-04-14"],
    });
    expect(hh69Schedule({ session_count: 0 }).session_count).toBe(10);
  });
});

describe("hh69ParseSkipDates / hh69IsDate", () => {
  it("sorts, removes repeats and blanks", () => {
    expect(hh69ParseSkipDates(["2027-04-14", "", " 2027-04-13 ", "2027-04-14"])).toEqual({ dates: ["2027-04-13", "2027-04-14"] });
  });

  it("refuses dates that do not exist and too many dates", () => {
    expect(hh69ParseSkipDates(["2027-02-30"])).toEqual({ error: "invalid" });
    expect(hh69ParseSkipDates(["14/04/2027"])).toEqual({ error: "invalid" });
    const many = Array.from({ length: 61 }, (_, index) => new Date(Date.UTC(2027, 0, 1 + index)).toISOString().slice(0, 10));
    expect(hh69ParseSkipDates(many)).toEqual({ error: "too-many" });
    expect(hh69IsDate("2028-02-29")).toBe(true);
    expect(hh69IsDate("2027-02-29")).toBe(false);
  });
});

describe("hh69OrderRounds", () => {
  it("puts groups Monday first, then by time of day", () => {
    const rounds = [
      { id: "sun", starts_at: "2027-01-03T02:00:00.000Z" }, // Sun 09:00
      { id: "mon-late", starts_at: "2027-01-04T11:00:00.000Z" }, // Mon 18:00
      { id: "mon-early", starts_at: "2027-01-11T09:30:00.000Z" }, // Mon 16:30, a week later
      { id: "sat", starts_at: "2027-01-09T02:00:00.000Z" }, // Sat 09:00
    ];
    expect(hh69OrderRounds(rounds).map((round) => round.id)).toEqual(["mon-early", "mon-late", "sat", "sun"]);
  });
});

describe("Thai series labels", () => {
  it("summarises a group and lists its dates", () => {
    const sessions = hh69SeriesSessions(monday, 8, ["2027-01-11"]);
    expect(hh69SeriesSummary(sessions)).toBe("8 ครั้ง · 4 ม.ค. 70 – 1 มี.ค. 70");
    expect(hh69SessionsText(sessions.slice(0, 3))).toBe("เรียน 3 ครั้ง: 4 ม.ค., 18 ม.ค., 25 ม.ค.");
  });

  it("adds the year to every date when the course crosses New Year", () => {
    const sessions = hh69SeriesSessions({ ends_at: "2026-12-21T10:30:00.000Z", starts_at: "2026-12-21T09:30:00.000Z" }, 3);
    expect(hh69SessionDateList(sessions)).toBe("21 ธ.ค. 69, 28 ธ.ค. 69, 4 ม.ค. 70");
  });
});
