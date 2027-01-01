import { describe, expect, it } from "vitest";

import { evenSizes, splitIntoFlights } from "./flights";

const players = (handicaps: (number | null)[]) => handicaps.map((handicap, i) => ({ handicap, id: `p${i + 1}` }));

describe("flights", () => {
  it("even sizes, larger first", () => {
    expect(evenSizes(9, 3)).toEqual([3, 3, 3]);
    expect(evenSizes(7, 2)).toEqual([4, 3]);
    expect(evenSizes(0, 2)).toEqual([]);
  });

  it("thirds: lowest handicaps in A, no handicap last", () => {
    const flights = splitIntoFlights(players([20, 5, null, 12, 30, 8, 15, 25, 1]), { mode: "thirds" });
    expect(flights.map((f) => [f.name, f.players.map((p) => p.handicap)])).toEqual([
      ["A", [1, 5, 8]],
      ["B", [12, 15, 20]],
      ["C", [25, 30, null]],
    ]);
    expect(splitIntoFlights(players([9, 4]), { mode: "thirds" }).map((f) => f.name)).toEqual(["A", "B"]);
  });

  it("ranges: club-defined handicap ranges", () => {
    const flights = splitIntoFlights(players([3, 14, 25, null, 40]), {
      mode: "ranges",
      ranges: [
        { maxHandicap: 12, minHandicap: 0, name: "A" },
        { maxHandicap: 20, minHandicap: 12.1, name: "B" },
        { maxHandicap: 36, minHandicap: 20.1, name: "C" },
      ],
    });
    expect(flights.map((f) => [f.name, f.players.map((p) => p.id)])).toEqual([
      ["A", ["p1"]],
      ["B", ["p2"]],
      ["C", ["p3"]],
      ["ไม่มีแต้มต่อ", ["p4"]],
      ["นอกไฟลท์", ["p5"]],
    ]);
  });

  it("single: everybody in one flight without a name, by handicap", () => {
    expect(splitIntoFlights(players([10, 2, null]), { mode: "single" }).map((f) => [f.name, f.players.map((p) => p.id)])).toEqual([["", ["p2", "p1", "p3"]]]);
    expect(splitIntoFlights([], { mode: "single" })).toEqual([]);
  });
});
