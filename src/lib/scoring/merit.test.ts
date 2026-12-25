import { describe, expect, it } from "vitest";

import {
  type MeritEvent,
  type MeritSettings,
  computeOrderOfMerit,
  defaultMeritSettings,
  eventMeritScores,
  formatMeritPoints,
  parsePointsTable,
  thaiYear,
} from "./merit";

const settings: MeritSettings = { ...defaultMeritSettings, participationPoints: 1, points: [10, 6, 4, 2] };

function event(id: string, date: string, results: [string | null, number | null, string?, number?][], weight = 1): MeritEvent {
  return {
    date,
    id,
    name: id,
    results: results.map(([memberId, rank, flight, flightRank]) => ({ flight: flight ?? "", flightRank: flightRank ?? null, memberId, rank })),
    weight,
  };
}

describe("parsePointsTable", () => {
  it("reads commas and spaces", () => {
    expect(parsePointsTable("25, 20 16,13")).toEqual({ error: null, points: [25, 20, 16, 13] });
  });
  it("refuses empty, decimals and rising points", () => {
    expect(parsePointsTable(" ").error).toBeTruthy();
    expect(parsePointsTable("10, 5.5").error).toBeTruthy();
    expect(parsePointsTable("10, 12").error).toBeTruthy();
  });
});

describe("eventMeritScores", () => {
  it("ranks members again without guests and adds points for playing", () => {
    const scores = eventMeritScores(settings, event("e1", "2026-01-10", [[null, 1], ["a", 2], ["b", 3], ["c", null]]));
    expect(scores.get("a")).toMatchObject({ points: 11, position: 1, tied: false });
    expect(scores.get("b")).toMatchObject({ points: 7, position: 2 });
    // No return: points for playing only.
    expect(scores.get("c")).toMatchObject({ points: 1, position: null });
    expect(scores.size).toBe(3);
  });

  it("splits the points of tied places", () => {
    const scores = eventMeritScores(settings, event("e1", "2026-01-10", [["a", 1], ["b", 2], ["c", 2], ["d", 4]]));
    expect(scores.get("b")).toMatchObject({ points: 6, position: 2, tied: true }); // (6 + 4) / 2 + 1
    expect(scores.get("c")?.points).toBe(6);
    expect(scores.get("d")).toMatchObject({ points: 3, position: 4 });
  });

  it("gives nothing past the end of the table, and doubles a major but not the points for playing", () => {
    const rows: [string, number][] = [["a", 1], ["b", 2], ["c", 3], ["d", 4], ["e", 5]];
    const scores = eventMeritScores(settings, event("e1", "2026-01-10", rows, 2));
    expect(scores.get("a")?.points).toBe(21);
    expect(scores.get("e")?.points).toBe(1);
  });

  it("does not count an event with weight 0", () => {
    expect(eventMeritScores(settings, event("e1", "2026-01-10", [["a", 1]], 0)).size).toBe(0);
  });

  it("ranks inside each flight", () => {
    const scores = eventMeritScores(
      { ...settings, basis: "flight" },
      event("e1", "2026-01-10", [["a", 1, "A", 1], ["b", 2, "B", 1], ["c", 3, "A", 2]]),
    );
    expect(scores.get("a")?.points).toBe(11);
    expect(scores.get("b")?.points).toBe(11);
    expect(scores.get("c")?.points).toBe(7);
  });
});

describe("computeOrderOfMerit", () => {
  const events = [
    event("e1", "2026-01-10", [["a", 1], ["b", 2], ["c", 3]]),
    event("e2", "2026-02-10", [["b", 1], ["a", 2]]),
    event("e3", "2026-03-10", [["c", 1], ["b", 2], ["a", 3]]),
  ];

  it("adds up every event by default", () => {
    const rows = computeOrderOfMerit(settings, events);
    // a: 11 + 7 + 5 = 23, b: 7 + 11 + 7 = 25, c: 5 + 11 = 16
    expect(rows.map((row) => [row.memberId, row.total, row.rank, row.played])).toEqual([
      ["b", 25, 1, 3],
      ["a", 23, 2, 3],
      ["c", 16, 3, 2],
    ]);
  });

  it("keeps only the best N events", () => {
    const rows = computeOrderOfMerit({ ...settings, bestOf: 2 }, events);
    const a = rows.find((row) => row.memberId === "a");
    expect(a?.total).toBe(18);
    expect(a?.events.find((score) => score.eventId === "e3")?.counted).toBe(false);
    expect(rows.find((row) => row.memberId === "c")?.total).toBe(16);
  });

  it("breaks a tie on the better best finish, else shares the rank", () => {
    const rows = computeOrderOfMerit({ ...settings, participationPoints: 0 }, [
      event("e1", "2026-01-10", [["a", 1]]),
      event("e2", "2026-02-10", [["x", 1], ["b", 2]]),
      event("e3", "2026-03-10", [["y", 1], ["z", 2], ["b", 3]]),
    ]);
    // a, x, y: 10 with a win; b: 6 + 4 = 10 with a best of 2nd; z: 6.
    const byId = new Map(rows.map((row) => [row.memberId, row]));
    for (const id of ["a", "x", "y"]) expect(byId.get(id)).toMatchObject({ rank: 1, tied: true, total: 10 });
    expect(byId.get("b")).toMatchObject({ bestPosition: 2, rank: 4, tied: false, total: 10 });
    expect(byId.get("z")).toMatchObject({ rank: 5, total: 6 });
  });

  it("orders event scores by date", () => {
    const rows = computeOrderOfMerit(settings, [events[2], events[0]]);
    expect(rows.find((row) => row.memberId === "a")?.events.map((score) => score.eventId)).toEqual(["e1", "e3"]);
  });
});

describe("format helpers", () => {
  it("shows halves and Thai years", () => {
    expect(formatMeritPoints(17.5)).toBe("17.5");
    expect(formatMeritPoints(18)).toBe("18");
    expect(thaiYear(2026)).toBe(2569);
  });
});
