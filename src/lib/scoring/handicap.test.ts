import { describe, expect, it } from "vitest";

import { defaultRules } from "./engine";
import {
  type HandicapRound,
  adjustedGrossScore,
  applyCaps,
  chooseHandicap,
  computeClubHandicap,
  defaultHandicapPolicy,
  differentialsToUse,
  exceptionalScoreReduction,
  formatHandicap,
  formatPcc,
  holeCaps,
  indexFromDifferentials,
  lowIndexBefore,
  normalizePcc,
  policyFromSettings,
  roundTenth,
  scoreDifferential,
  shiftDate,
} from "./handicap";

const pars = defaultRules.pars; // par 72
const si = defaultRules.strokeIndex;
const card = (over: number) => pars.map((par) => par + over);

function round(id: string, date: string, strokes: (number | null)[], extra: Partial<HandicapRound> = {}): HandicapRound {
  return { courseRating: 72, date, id, pars, slopeRating: 113, strokeIndex: si, strokes, ...extra };
}

describe("score differential", () => {
  it("is 113 / slope x (adjusted gross - course rating), one decimal", () => {
    expect(scoreDifferential(90, 72, 113)).toBe(18);
    expect(scoreDifferential(85, 71.2, 125)).toBe(12.5); // 0.904 x 13.8 = 12.475
    expect(scoreDifferential(70, 71.5, 130)).toBe(-1.3); // 0.869 x -1.5 = -1.304
  });

  it("rounds half away from zero and never returns -0", () => {
    expect(roundTenth(12.45)).toBe(12.5);
    expect(roundTenth(-0.04)).toBe(0);
    expect(Object.is(roundTenth(-0.04), -0)).toBe(false);
  });
});

describe("net double bogey", () => {
  it("caps at par + 5 without a handicap", () => {
    expect(holeCaps([4, 3, 5], [1, 2, 3], null)).toEqual([9, 8, 10]);
  });

  it("caps at par + 2 + strokes received", () => {
    const caps = holeCaps(pars, si, 20);
    // SI 1 and 2 get 2 strokes, the rest 1
    expect(caps[si.indexOf(1)]).toBe(pars[si.indexOf(1)] + 4);
    expect(caps[si.indexOf(3)]).toBe(pars[si.indexOf(3)] + 3);
  });

  it("adjusts a blow-up hole and counts pickups as the cap", () => {
    const strokes = card(1);
    strokes[0] = 12; // par 4, SI 7, course handicap 18 -> cap 4 + 2 + 1 = 7
    expect(adjustedGrossScore({ courseHcp: 18, pars, strokeIndex: si, strokes })).toBe(90 - 5 + 7);

    const picked: (number | null)[] = card(1);
    picked[0] = null;
    const pickups = pars.map((_, i) => i === 0);
    expect(adjustedGrossScore({ courseHcp: 18, pars, pickups, strokeIndex: si, strokes: picked })).toBe(90 - 5 + 7);
  });

  it("fills up to 4 unplayed holes with net par and refuses fewer than 14 holes", () => {
    const strokes: (number | null)[] = card(1);
    strokes[16] = null;
    strokes[17] = null;
    // course handicap 0: unplayed holes count as par
    expect(adjustedGrossScore({ courseHcp: 0, pars, strokeIndex: si, strokes })).toBe(88);
    const short = card(1).map((value, i) => (i < 13 ? value : null));
    expect(adjustedGrossScore({ courseHcp: 0, pars, strokeIndex: si, strokes: short })).toBeNull();
  });
});

describe("WHS small-sample table", () => {
  it.each([
    [2, null],
    [3, { adjustment: -2, use: 1 }],
    [4, { adjustment: -1, use: 1 }],
    [5, { adjustment: 0, use: 1 }],
    [6, { adjustment: -1, use: 2 }],
    [8, { adjustment: 0, use: 2 }],
    [9, { adjustment: 0, use: 3 }],
    [12, { adjustment: 0, use: 4 }],
    [15, { adjustment: 0, use: 5 }],
    [17, { adjustment: 0, use: 6 }],
    [19, { adjustment: 0, use: 7 }],
    [20, { adjustment: 0, use: 8 }],
    [35, { adjustment: 0, use: 8 }],
  ])("%i rounds", (count, expected) => {
    expect(differentialsToUse(count)).toEqual(expected);
  });

  it("3 rounds: lowest minus 2", () => {
    expect(indexFromDifferentials([20, 15.4, 18])).toBe(13.4);
  });

  it("6 rounds: average of lowest 2 minus 1", () => {
    expect(indexFromDifferentials([20, 10, 12, 30, 25, 22])).toBe(10);
  });
});

describe("best 8 of the latest 20", () => {
  it("ignores rounds older than the latest 20", () => {
    // newest first: 20 rounds at 20.0, then 5 very good old rounds
    const differentials = [...Array(20).fill(20), 1, 1, 1, 1, 1];
    expect(indexFromDifferentials(differentials)).toBe(20);
  });

  it("averages the 8 lowest of 20", () => {
    const differentials = [10, 11, 12, 13, 14, 15, 16, 17, ...Array(12).fill(30)];
    expect(indexFromDifferentials(differentials)).toBe(13.5);
  });

  it("caps at 54", () => {
    expect(indexFromDifferentials([80, 90, 85])).toBe(54);
  });
});

describe("computeClubHandicap", () => {
  it("needs 3 rated rounds; unrated rounds do not count", () => {
    const rounds = [
      round("a", "2026-01-01", card(1)),
      round("b", "2026-02-01", card(1)),
      round("c", "2026-03-01", card(1), { courseRating: null }),
    ];
    const result = computeClubHandicap(rounds);
    expect(result.index).toBeNull();
    expect(result.rounds).toBe(2);
  });

  it("computes from differentials and marks the ones used", () => {
    const rounds = [
      round("a", "2026-01-01", card(1)), // 90 -> 18.0
      round("b", "2026-02-01", card(0.5).map((v, i) => (i % 2 ? Math.ceil(v) : Math.floor(v)))), // 81 -> 9.0
      round("c", "2026-03-01", card(1).map((v, i) => (i < 6 ? v - 1 : v))), // 84 -> 12.0
    ];
    const result = computeClubHandicap(rounds);
    expect(result.rounds).toBe(3);
    expect(result.differentials.map((row) => row.id)).toEqual(["c", "b", "a"]);
    expect(result.index).toBe(7); // lowest 9.0 - 2.0
    expect(result.differentials.filter((row) => row.used).map((row) => row.id)).toEqual(["b"]);
  });

  it("uses the handicap held at the time for net double bogey", () => {
    const blowUp = card(1);
    blowUp[0] = 15; // par 4 SI 7
    // no initial index: cap par + 5 = 9 -> 90 - 5 + 9 = 94
    expect(computeClubHandicap([round("x", "2026-01-01", blowUp)]).differentials[0].adjustedGross).toBe(94);
    // initial index 0 at slope 113 / CR 72 -> course handicap 0 -> cap par + 2 = 6 -> 91
    expect(computeClubHandicap([round("x", "2026-01-01", blowUp)], { initialIndex: 0 }).differentials[0].adjustedGross).toBe(91);
  });

  it("slope changes the differential", () => {
    const result = computeClubHandicap([
      round("a", "2026-01-01", card(1), { courseRating: 70, slopeRating: 130 }),
      round("b", "2026-01-02", card(1), { courseRating: 70, slopeRating: 130 }),
      round("c", "2026-01-03", card(1), { courseRating: 70, slopeRating: 130 }),
    ]);
    // 113/130 x (90 - 70) = 17.4 -> lowest 17.4 - 2 = 15.4 (later rounds capped with that index, still 90)
    expect(result.differentials[0].differential).toBe(17.4);
    expect(result.index).toBe(15.4);
  });
});

describe("chooseHandicap", () => {
  it("club falls back to the club's manual handicap, official stands alone", () => {
    expect(chooseHandicap("club", { club: 12.3, manual: 18, official: 10 })).toEqual({ basis: "club", value: 12.3 });
    expect(chooseHandicap("club", { club: null, manual: 18, official: 10 })).toEqual({ basis: "club_initial", value: 18 });
    expect(chooseHandicap("official", { club: 12.3, manual: 18, official: null })).toEqual({ basis: "none", value: null });
    expect(chooseHandicap("official", { club: 12.3, manual: 18, official: 9.9 })).toEqual({ basis: "official", value: 9.9 });
    expect(chooseHandicap("none", { club: 12.3, manual: 18, official: 9.9 }).value).toBeNull();
    expect(chooseHandicap("system36", { club: null, manual: 18, official: 9.9 }).value).toBe(18);
  });

  it("formats plus handicaps", () => {
    expect(formatHandicap(-1.5)).toBe("+1.5");
    expect(formatHandicap(12)).toBe("12.0");
    expect(formatHandicap(null)).toBe("ยังไม่มี");
  });
});

// ---------- round 3: PCC, exceptional score reduction, soft / hard cap ----------

/** A par-72 card of exactly `total` strokes: +1 on the first holes, then +2, never above par + 2. */
function cardTotal(total: number) {
  const over = total - 72;
  return pars.map((par, i) => par + (i < over ? 1 : 0) + (i < over - 18 ? 1 : 0));
}

/** `count` daily rounds from `start` with the same adjusted gross (CR 72 / slope 113: differential = gross - 72). */
function series(prefix: string, start: string, count: number, total: number, extra: Partial<HandicapRound> = {}) {
  return Array.from({ length: count }, (_, i) => round(`${prefix}${String(i + 1).padStart(2, "0")}`, shiftDate(start, i), cardTotal(total), extra));
}

describe("playing conditions calculation (PCC)", () => {
  it("is subtracted from the course rating in the differential", () => {
    // 113 / 125 = 0.904; 85 - 71.2 = 13.8
    expect(scoreDifferential(85, 71.2, 125)).toBe(12.5); // 0.904 x 13.8 = 12.48
    expect(scoreDifferential(85, 71.2, 125, 1)).toBe(11.6); // hard day: 0.904 x 12.8 = 11.57
    expect(scoreDifferential(85, 71.2, 125, 3)).toBe(9.8); // 0.904 x 10.8 = 9.76
    expect(scoreDifferential(85, 71.2, 125, -1)).toBe(13.4); // easy day: 0.904 x 14.8 = 13.38
  });

  it("comes from the round; missing or out of range counts as 0", () => {
    const result = computeClubHandicap([
      round("a", "2026-01-01", cardTotal(90), { pcc: 2 }), // 90 - 72 - 2 = 16.0
      round("b", "2026-01-02", cardTotal(90)), // 18.0
      round("c", "2026-01-03", cardTotal(90), { pcc: 7 }), // invalid -> 0 -> 18.0
    ]);
    expect(result.differentials.map((row) => [row.id, row.pcc, row.differential])).toEqual([
      ["c", 0, 18],
      ["b", 0, 18],
      ["a", 2, 16],
    ]);
    expect(result.index).toBe(14); // lowest 16.0 - 2.0 (3 rounds)
    expect(normalizePcc("2")).toBe(2);
    expect(normalizePcc(-1)).toBe(-1);
    expect(normalizePcc(-2)).toBe(0);
    expect(normalizePcc(1.5)).toBe(0);
    expect(normalizePcc(null)).toBe(0);
    expect(formatPcc(1)).toBe("+1");
    expect(formatPcc(0)).toBe("0");
    expect(formatPcc(-1)).toBe("-1");
  });
});

describe("exceptional score reduction", () => {
  it("is -1 from 7.0 below the handicap held, -2 from 10.0 below", () => {
    expect(exceptionalScoreReduction(20, 13.1)).toBe(0); // 6.9 below
    expect(exceptionalScoreReduction(20, 13)).toBe(-1); // 7.0 below
    expect(exceptionalScoreReduction(20, 10.1)).toBe(-1); // 9.9 below
    expect(exceptionalScoreReduction(20, 10)).toBe(-2); // 10.0 below
    expect(exceptionalScoreReduction(null, 0)).toBe(0); // no handicap yet
  });

  // 20 rounds at 20.0 (index 20.0), then one exceptional round.
  const twenty = series("r", "2026-01-01", 20, 92);

  it("worked example: 12.5 on a 20.0 handicap takes 1.0 off the latest 20", () => {
    const before = computeClubHandicap(twenty);
    expect(before.index).toBe(20);

    // CR 71.5: 84 - 71.5 = 12.5 -> 7.5 below 20.0 -> -1.0
    const result = computeClubHandicap([...twenty, round("x", "2026-02-01", cardTotal(84), { courseRating: 71.5 })]);
    const latest = result.differentials[0];
    expect(latest).toMatchObject({ adjustment: -1, differential: 11.5, exceptional: -1, id: "x", scoreDifferential: 12.5 });
    // every differential of the latest 20 carries the -1.0; the oldest round (r01) is out of the window
    expect(result.differentials).toHaveLength(20);
    expect(result.differentials.every((row) => row.adjustment === -1)).toBe(true);
    // best 8: 11.5 + 7 x 19.0 = 144.5 / 8 = 18.06 -> 18.1 (without the reduction 19.1)
    expect(result.index).toBe(18.1);
    expect(computeClubHandicap([...twenty, round("x", "2026-02-01", cardTotal(84), { courseRating: 71.5 })], {
      policy: { ...defaultHandicapPolicy, exceptionalScoreReduction: false },
    }).index).toBe(19.1);
  });

  it("worked example: 9.5 on a 20.0 handicap takes 2.0 off", () => {
    // 81 - 71.5 = 9.5 -> 10.5 below -> -2.0; best 8: 7.5 + 7 x 18.0 = 133.5 / 8 = 16.69 -> 16.7
    const result = computeClubHandicap([...twenty, round("x", "2026-02-01", cardTotal(81), { courseRating: 71.5 })]);
    expect(result.differentials[0].exceptional).toBe(-2);
    expect(result.index).toBe(16.7);
  });

  it("is not checked against the handicap the club entered by hand", () => {
    const result = computeClubHandicap(series("n", "2026-01-01", 3, 82), { initialIndex: 30 });
    expect(result.differentials.every((row) => row.exceptional === 0 && row.adjustment === 0)).toBe(true);
    expect(result.index).toBe(8); // 10.0 - 2.0
  });
});

describe("soft and hard cap", () => {
  it("halves the increase above 3.0 and stops at 5.0 over the low index", () => {
    expect(applyCaps(12.5, 10)).toEqual({ cap: null, index: 12.5 }); // +2.5: no cap
    expect(applyCaps(13, 10)).toEqual({ cap: null, index: 13 }); // +3.0 exactly: no cap
    expect(applyCaps(14, 10)).toEqual({ cap: "soft", index: 13.5 }); // 10 + 3 + 1.0 / 2
    expect(applyCaps(17, 10)).toEqual({ cap: "soft", index: 15 }); // 10 + 3 + 4.0 / 2 = 15.0 (= hard limit)
    expect(applyCaps(18, 10)).toEqual({ cap: "hard", index: 15 }); // soft 15.5 -> hard 10 + 5
    expect(applyCaps(9, 10)).toEqual({ cap: null, index: 9 }); // going down is never capped
    expect(applyCaps(18, null)).toEqual({ cap: null, index: 18 }); // no low index yet
    expect(applyCaps(18, 10, { ...defaultHandicapPolicy, caps: false })).toEqual({ cap: null, index: 18 });
    // club limits 2.0 / 4.0: 10 + 2 + 2.0 / 2 = 13.0; 18 -> soft 15.0 -> hard 14.0
    expect(applyCaps(14, 10, { caps: true, hardCap: 4, softCap: 2 })).toEqual({ cap: "soft", index: 13 });
    expect(applyCaps(18, 10, { caps: true, hardCap: 4, softCap: 2 })).toEqual({ cap: "hard", index: 14 });
  });

  it("low index = lowest handicap held in the 365 days before the round", () => {
    const history = [
      { date: "2024-12-01", index: 6 },
      { date: "2025-02-01", index: 10 },
      { date: "2025-08-01", index: 12 },
    ];
    expect(shiftDate("2026-03-01", -365)).toBe("2025-03-01");
    // window 2025-03-01 .. 2026-02-28: 12.0 made inside it, 10.0 already in effect when it opened
    expect(lowIndexBefore(history, "2026-03-01")).toBe(10);
    // a revision made on the round's own day does not count
    expect(lowIndexBefore(history, "2025-08-01")).toBe(6);
    expect(lowIndexBefore(history, "2024-12-01")).toBeNull();
  });

  // 20 rounds at 10.0 in January 2025, then rounds at 30.0 from March 2026 (one a day).
  const good = series("g", "2025-01-01", 20, 82);
  const bad = (count: number) => series("b", "2026-03-01", count, 102);

  it("worked example: soft cap", () => {
    // 14 bad rounds: window = 6 x 10.0 + 14 x 30.0 -> best 8 = 6 x 10 + 2 x 30 = 120 / 8 = 15.0
    // low index 10.0 (in effect since January 2025) -> 10 + 3 + (5.0 - 3) / 2 = 14.0
    const result = computeClubHandicap([...good, ...bad(14)]);
    expect(result).toMatchObject({ calculated: 15, cap: "soft", index: 14, lowIndex: 10 });
  });

  it("worked example: hard cap", () => {
    // 15 bad rounds: best 8 = 5 x 10 + 3 x 30 = 140 / 8 = 17.5 -> soft 15.3 -> hard 10 + 5 = 15.0
    const result = computeClubHandicap([...good, ...bad(15)]);
    expect(result).toMatchObject({ calculated: 17.5, cap: "hard", index: 15, lowIndex: 10 });
    expect(result.history.at(-2)).toMatchObject({ cap: "soft", date: "2026-03-14", index: 14 });
    expect(computeClubHandicap([...good, ...bad(15)], { policy: { ...defaultHandicapPolicy, caps: false } }).index).toBe(17.5);
  });

  it("needs 20 rounds before a low index exists", () => {
    const result = computeClubHandicap(series("s", "2026-01-01", 19, 82));
    expect(result.rounds).toBe(19);
    expect(result.lowIndex).toBeNull();
    expect(result.history.every((revision) => revision.lowIndex === null)).toBe(true);
  });
});

describe("club settings", () => {
  it("fall back to the WHS defaults", () => {
    expect(policyFromSettings(null)).toEqual(defaultHandicapPolicy);
    expect(policyFromSettings({ caps_enabled: false, esr_enabled: true, hard_cap: "4.0", soft_cap: 2 })).toEqual({
      caps: false,
      exceptionalScoreReduction: true,
      hardCap: 4,
      softCap: 2,
    });
  });
});
