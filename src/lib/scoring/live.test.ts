import { describe, expect, it } from "vitest";

import { type CompetitionRules, computeLeaderboard, defaultRules } from "@/lib/scoring/engine";
import {
  type LiveInput,
  computeLiveBoard,
  formatLiveValue,
  formatToPar,
  holeOrder,
  liveMetric,
  liveProgress,
  liveStanding,
} from "@/lib/scoring/live";

const pars = defaultRules.pars;
const blank = () => Array.from({ length: 18 }, () => null as number | null);
/** Strokes on the first `holes` holes: par + over[i]. */
function card(holes: number, over: number[] = []) {
  return blank().map((_, i) => (i < holes ? pars[i] + (over[i] ?? 0) : null));
}
function player(id: string, strokes: (number | null)[], extra: Partial<LiveInput> = {}): LiveInput {
  return { handicapIndex: null, id, name: id, state: "playing", strokes, ...extra };
}

describe("liveMetric", () => {
  it("picks the figure that works part-way through a round", () => {
    expect(liveMetric({ format: "stableford", handicapSource: "club" })).toBe("points");
    expect(liveMetric({ format: "stroke_net", handicapSource: "club" })).toBe("net_to_par");
    expect(liveMetric({ format: "stroke_net", handicapSource: "none" })).toBe("to_par");
    expect(liveMetric({ format: "stroke_net", handicapSource: "double_peoria" })).toBe("to_par");
    expect(liveMetric({ format: "stroke_gross", handicapSource: "club" })).toBe("to_par");
    expect(liveMetric({ format: "system36", handicapSource: "system36" })).toBe("to_par");
  });
});

describe("formatToPar", () => {
  it("writes even, over and under", () => {
    expect(formatToPar(0)).toBe("E");
    expect(formatToPar(3)).toBe("+3");
    expect(formatToPar(-2)).toBe("−2");
    expect(formatLiveValue("points", 18)).toBe("18");
    expect(formatLiveValue("to_par", null)).toBe("–");
  });
});

describe("holeOrder", () => {
  it("starts on the group's tee and wraps round", () => {
    expect(holeOrder(1).slice(0, 3)).toEqual([0, 1, 2]);
    expect(holeOrder(10)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(holeOrder(null)[0]).toBe(0);
    expect(holeOrder(25)[0]).toBe(0);
  });
});

describe("liveStanding", () => {
  const gross: CompetitionRules = { ...defaultRules, format: "stroke_gross" };

  it("counts strokes against par on the holes played", () => {
    expect(liveStanding(gross, player("a", card(5, [1, 0, -1, 2, 0])))).toEqual({ noReturn: false, thru: 5, value: 2 });
  });

  it("nothing yet before the first hole", () => {
    expect(liveStanding(gross, player("a", blank()))).toEqual({ noReturn: false, thru: 0, value: null });
  });

  it("takes off the strokes received on the holes played in net stroke play", () => {
    // Handicap 18 = one stroke a hole; 3 holes at one over par = net level.
    expect(liveStanding(defaultRules, player("a", card(3, [1, 1, 1]), { handicapIndex: 18 })).value).toBe(0);
    // Handicap 4: strokes only on SI 1-4 (holes 4, 9, 13, 18); holes 1-3 at bogey = +3.
    expect(liveStanding(defaultRules, player("a", card(3, [1, 1, 1]), { handicapIndex: 4 })).value).toBe(3);
  });

  it("a pickup in stroke play is no return", () => {
    const strokes = card(4);
    strokes[4] = null;
    const pickups = Array.from({ length: 18 }, (_, i) => i === 4);
    expect(liveStanding(gross, player("a", strokes, { pickups }))).toEqual({ noReturn: true, thru: 5, value: null });
  });

  it("stableford adds points so far and a pickup scores 0", () => {
    const stableford: CompetitionRules = { ...defaultRules, format: "stableford", handicapSource: "none" };
    const strokes = card(3);
    strokes[3] = null;
    const pickups = Array.from({ length: 18 }, (_, i) => i === 3);
    expect(liveStanding(stableford, player("a", strokes, { pickups }))).toEqual({ noReturn: false, thru: 4, value: 6 });
  });

  it("a complete net card agrees with the official net minus par", () => {
    const strokes = pars.map((par, i) => par + (i % 3 === 0 ? 1 : 0));
    const live = liveStanding(defaultRules, player("a", strokes, { handicapIndex: 10 }));
    const official = computeLeaderboard(defaultRules, [{ handicapIndex: 10, id: "a", name: "a", strokes }]).overall[0];
    expect(live.value).toBe((official.net ?? 0) - pars.reduce((a, b) => a + b, 0));
  });
});

describe("computeLiveBoard", () => {
  const gross: CompetitionRules = { ...defaultRules, format: "stroke_gross" };

  it("ranks by the live figure, shares ties, and lists no-returns and not-started last", () => {
    const pickups = Array.from({ length: 18 }, (_, i) => i === 0);
    const board = computeLiveBoard(gross, [
      player("ช้า", card(9, [1, 1])),
      player("นำ", card(4, [-1])),
      player("เท่า", card(12, [0, 1, -1, 0, 0, 0, 0, 0, 0, 1, 1])),
      player("เก็บลูก", blank(), { pickups }),
      player("รอ", blank(), { state: "not_started" }),
    ]);
    expect(board.metric).toBe("to_par");
    expect(board.overall.map((row) => [row.name, row.rank, row.value])).toEqual([
      ["นำ", 1, -1],
      ["เท่า", 2, 2],
      ["ช้า", 2, 2],
      ["เก็บลูก", null, null],
      ["รอ", null, null],
    ]);
  });

  it("stableford: more points ranks higher", () => {
    const stableford: CompetitionRules = { ...defaultRules, format: "stableford", handicapSource: "none" };
    const board = computeLiveBoard(stableford, [player("a", card(2, [1, 1])), player("b", card(2))]);
    expect(board.overall.map((row) => [row.name, row.value])).toEqual([["b", 4], ["a", 2]]);
  });

  it("ranks inside flights too", () => {
    const rules: CompetitionRules = {
      ...gross,
      flights: [{ maxHandicap: 12, minHandicap: 0, name: "A" }, { maxHandicap: 36, minHandicap: 12.1, name: "B" }],
    };
    const board = computeLiveBoard(rules, [
      player("a1", card(3, [1]), { handicapIndex: 5 }),
      player("b1", card(3, [2]), { handicapIndex: 20 }),
      player("a2", card(3), { handicapIndex: 8 }),
    ]);
    expect(board.flights.map((flight) => [flight.name, flight.rows.map((row) => `${row.name}:${row.flightRank}`)])).toEqual([
      ["A", ["a2:1", "a1:2"]],
      ["B", ["b1:1"]],
    ]);
    expect(board.overall.find((row) => row.name === "b1")?.rank).toBe(3);
  });

  it("ranks inside the event's divisions while the round is on", () => {
    const rules: CompetitionRules = { ...gross, divisions: ["ชาย", "หญิง"], flightBy: "division" };
    const board = computeLiveBoard(rules, [
      player("w1", card(3, [2]), { division: "หญิง" }),
      player("m1", card(3, [1]), { division: "ชาย" }),
      player("m2", card(3), { division: "ชาย" }),
      player("w2", blank(), { division: "หญิง" }),
    ]);
    expect(board.flights.map((flight) => [flight.name, flight.rows.map((row) => `${row.name}:${row.flightRank}`)])).toEqual([
      ["ชาย", ["m2:1", "m1:2"]],
      ["หญิง", ["w1:1", "w2:null"]],
    ]);
  });
});

describe("liveProgress", () => {
  it("says where each player is", () => {
    expect(liveProgress({ noReturn: false, state: "playing", thru: 7 })).toBe("เล่นแล้ว 7 หลุม");
    expect(liveProgress({ noReturn: false, state: "playing", thru: 18 })).toBe("ครบ 18 หลุม");
    expect(liveProgress({ noReturn: true, state: "playing", thru: 9 })).toBe("เล่นแล้ว 9 หลุม · เก็บลูก");
    expect(liveProgress({ noReturn: false, state: "playing", thru: 0 })).toBe("ยังไม่เริ่ม");
    expect(liveProgress({ noReturn: false, state: "submitted", thru: 18 })).toBe("ส่งการ์ดแล้ว รอยืนยัน");
    expect(liveProgress({ noReturn: false, state: "verified", thru: 18 })).toBe("ยืนยันแล้ว");
  });
});
