import { describe, expect, it } from "vitest";

import { type CompetitionRules, defaultRules } from "@/lib/scoring/engine";
import { formatAverage, holeAverages } from "@/lib/scoring/hole-difficulty";

const rules: CompetitionRules = { ...defaultRules, courseTeeId: "white", format: "stroke_gross" };
const over = (extra: Record<number, number>, holes = 18) => rules.pars.map((par, i) => (i < holes ? par + (extra[i + 1] ?? 0) : null));
const field = (count: number, strokes: (number | null)[]) => Array.from({ length: count }, () => ({ strokes }));

describe("holeAverages", () => {
  it("lists the holes hardest first with their par and SI", () => {
    const result = holeAverages(rules, [...field(3, over({ 3: 2, 7: 1 })), ...field(2, over({ 3: 1, 7: 1 }))])!;
    expect(result).toHaveLength(18);
    expect(result[0]).toEqual({ average: 1.6, hole: 3, par: 3, players: 5, rank: 1, strokeIndex: 15 });
    expect(result[1]).toMatchObject({ average: 1, hole: 7, rank: 2 });
    // All level after that: the course's own SI order.
    expect(result[2]).toMatchObject({ average: 0, hole: 4, strokeIndex: 1 });
  });

  it("waits until enough holes have enough scores", () => {
    expect(holeAverages(rules, field(4, over({})))).toBeNull();
    expect(holeAverages(rules, field(5, over({}, 8)))).toBeNull();
    expect(holeAverages(rules, field(5, over({}, 9)))).toHaveLength(9);
    expect(holeAverages(rules, [])).toBeNull();
    // A page about finished cards shows what there is.
    expect(holeAverages(rules, field(1, over({}, 3)), { minHoles: 1, minScores: 1 })).toHaveLength(3);
  });

  it("measures each player against the par of their own tee", () => {
    const red = { courseRating: null, id: "red", name: "ทีแดง", pars: rules.pars.map((par, i) => (i === 0 ? 5 : par)), slopeRating: null, strokeIndex: rules.strokeIndex };
    const strokes = over({ 1: 1 });
    const result = holeAverages(rules, [...field(5, strokes), ...field(5, strokes).map((player) => ({ ...player, tee: red }))])!;
    // Five on a par 4 is one over, five on a par 5 is level: half a stroke on average.
    expect(result.find((row) => row.hole === 1)).toMatchObject({ average: 0.5, par: 4, players: 10 });
  });

  it("leaves picked-up holes out of the average", () => {
    const pickedUp = over({ 2: 3 }).map((value, i) => (i === 1 ? null : value));
    const result = holeAverages(rules, [...field(5, over({ 2: 1 })), ...field(5, pickedUp)])!;
    expect(result.find((row) => row.hole === 2)).toMatchObject({ average: 1, players: 5 });
  });
});

describe("formatAverage", () => {
  it("always shows the sign and two decimals", () => {
    expect([formatAverage(0.85), formatAverage(-0.2), formatAverage(0)]).toEqual(["+0.85", "−0.20", "0.00"]);
  });
});
