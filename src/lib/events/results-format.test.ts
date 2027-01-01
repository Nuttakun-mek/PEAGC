import { describe, expect, it } from "vitest";

import { type CompetitionRules, computeLeaderboard, defaultRules } from "../scoring/engine";

import { type ResultsRow, rankedOn, resultsGroups, sameResults, sortResults } from "./results-format";

const gross: CompetitionRules = { ...defaultRules, format: "stroke_gross", handicapSource: "none" };
/** Par on every hole but the first `over`, which cost one more. */
const player = (id: string, over: number, extra: { division?: string; strokes?: (number | null)[] } = {}) => ({
  handicapIndex: null,
  id,
  name: id,
  strokes: gross.pars.map((par, i) => par + (i < over ? 1 : 0)),
  ...extra,
});

describe("the number a competition is ranked on", () => {
  it("follows the format", () => {
    const row = { gross: 90, net: 72, points: 34 };
    const values = Object.entries(rankedOn).map(([format, { of }]) => [format, of(row)]);
    expect(Object.fromEntries(values)).toEqual({ stableford: 34, stroke_gross: 90, stroke_net: 72, system36: 72 });
  });
});

describe("the results tables", () => {
  const person = (row: { id: string }) => ({ groupNo: row.id === "a" ? 1 : 2, name: `คุณ ${row.id}` });

  it("are one table with both nines when the competition is not split", () => {
    const board = computeLeaderboard(gross, [player("b", 11), player("a", 2)]);
    expect(resultsGroups(gross, board, person)).toEqual([
      {
        name: "",
        rows: [
          { back: 36, front: 38, groupNo: 1, name: "คุณ a", order: 1, rank: 1, score: null, total: 74 },
          { back: 38, front: 45, groupNo: 2, name: "คุณ b", order: 2, rank: 2, score: null, total: 83 },
        ],
      },
    ]);
  });

  it("are one per division, each with its own places", () => {
    const rules: CompetitionRules = { ...gross, divisions: ["ชาย", "หญิง"], flightBy: "division" };
    const board = computeLeaderboard(rules, [player("a", 1, { division: "ชาย" }), player("b", 5, { division: "หญิง" }), player("c", 3, { division: "ชาย" })]);
    const groups = resultsGroups(rules, board, person);
    expect(groups.map((group) => [group.name, group.rows.map((row) => row.rank)])).toEqual([["ชาย", [1, 2]], ["หญิง", [1]]]);
  });

  it("show what the ranking counts besides the total, and nothing for a nine that is not finished", () => {
    const rules: CompetitionRules = { ...defaultRules, flights: [{ maxHandicap: 36, minHandicap: 0, name: "A" }], format: "stableford", handicapSource: "none" };
    const card = { ...player("a", 0), handicapIndex: 10 };
    card.strokes = card.strokes.map((value, i) => (i === 17 ? null : value)) as number[];
    const [group] = resultsGroups(rules, computeLeaderboard(rules, [card]), person);
    expect(group.name).toBe("ไฟลท์ A");
    expect(group.rows[0]).toMatchObject({ back: null, front: 36, rank: null, score: 34, total: null });
  });

  it("are none without cards", () => {
    expect(resultsGroups(gross, computeLeaderboard(gross, []), person)).toEqual([]);
  });
});

describe("sorting a results table", () => {
  const row = (order: number, values: Partial<ResultsRow>): ResultsRow => ({ back: 40, front: 40, groupNo: 1, name: "ก", order, rank: order, score: null, total: 80, ...values });
  const rows = [
    row(1, { front: 41, name: "สมชาย ใ.", total: 78 }),
    row(2, { front: 38, name: "กมล ด.", total: 80 }),
    row(3, { front: 41, name: "เอก ม.", total: 82 }),
    row(4, { front: null, name: "ขจร ร.", rank: null, total: null }),
  ];
  const order = (...args: Parameters<typeof sortResults>) => sortResults(...args).map((item) => item.order);

  it("keeps the official order between equal values, both ways", () => {
    expect(order(rows, "front", false)).toEqual([2, 1, 3, 4]);
    expect(order(rows, "front", true)).toEqual([1, 3, 2, 4]);
  });

  it("sorts names the Thai way: the leading vowel does not count first", () => {
    expect(order(rows, "name", false)).toEqual([2, 4, 1, 3]);
  });

  it("leaves people without a result at the bottom, and the rows it was given alone", () => {
    expect(order(rows, "total", true)).toEqual([3, 2, 1, 4]);
    expect(order(rows, "rank", true)).toEqual([3, 2, 1, 4]);
    expect(rows.map((item) => item.order)).toEqual([1, 2, 3, 4]);
  });
});

describe("the announced result against the cards", () => {
  it("matches until a card changes or is added", () => {
    // Stored as JSON and read back.
    const stored = JSON.parse(JSON.stringify(computeLeaderboard(gross, [player("a", 1), player("b", 3)])));
    expect(sameResults(stored, computeLeaderboard(gross, [player("b", 3), player("a", 1)]))).toBe(true);
    expect(sameResults(stored, computeLeaderboard(gross, [player("a", 4), player("b", 3)]))).toBe(false);
    expect(sameResults(stored, computeLeaderboard(gross, [player("a", 1), player("b", 3), player("c", 5)]))).toBe(false);
  });
});
