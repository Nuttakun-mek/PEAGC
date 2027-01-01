import { describe, expect, it } from "vitest";

import {
  analyseHoles,
  analyseRound,
  averageRound,
  compareRounds,
  divisionOf,
  formatMeanToPar,
  formatPerHole,
  hardestFirst,
  holeList,
  holesFinding,
  playerRows,
  printedRules,
  roundNotes,
  scoringProfile,
  sortPlayers,
} from "@/lib/scoring/analysis";
import { type CompetitionRules, NO_DIVISION, type PlayerInput, type PlayerTee, computeLeaderboard, defaultRules } from "@/lib/scoring/engine";
import { holeAverages } from "@/lib/scoring/hole-difficulty";

// Pars 4 4 3 5 4 4 3 4 5 / 4 4 3 5 4 4 3 4 5. SI 1 is hole 4, SI 16 hole 12, SI 18 hole 16.
const rules: CompetitionRules = { ...defaultRules, courseTeeId: "white", format: "stroke_gross", handicapSource: "none", teeName: "ทีขาว" };
const red: PlayerTee = {
  courseRating: null,
  id: "red",
  name: "ทีแดง",
  // Hole 1 is a par 5 from the red tee, and the ladies' SI runs the other way round.
  pars: rules.pars.map((par, i) => (i === 0 ? 5 : par)),
  slopeRating: null,
  strokeIndex: rules.strokeIndex.map((value) => 19 - value),
};

/** A card in strokes over par: hole → over, "x" = picked up, null = empty; the rest is `base` over. */
function card(id: string, holes: Record<number, number | "x" | null> = {}, extra: Partial<PlayerInput> & { base?: number } = {}): PlayerInput {
  const { base = 0, ...player } = extra;
  const over = rules.pars.map((_, i) => (i + 1 in holes ? holes[i + 1] : base));
  return {
    handicapIndex: null,
    id,
    name: id,
    pickups: over.map((value) => value === "x"),
    strokes: over.map((value, i) => (typeof value === "number" ? rules.pars[i] + value : null)),
    ...player,
  };
}
const cards = (count: number, holes: Parameters<typeof card>[1] = {}, extra: Parameters<typeof card>[2] = {}) =>
  Array.from({ length: count }, (_, i) => card(`p${i + 1}`, holes, extra));
const hole = <T extends { hole: number }>(holes: T[], number: number) => holes.find((item) => item.hole === number)!;

describe("analyseHoles", () => {
  it("holds how a hole played against its printed SI", () => {
    const holes = analyseHoles(rules, [...cards(4, { 4: 1, 12: 2 }), card("p5", { 4: 1, 12: 1 }), card("p6", { 4: 1, 12: 4 })]);
    expect(holes.map((item) => item.hole)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(hole(holes, 12)).toEqual({
      average: 2.17,
      cards: 6,
      differs: "harder",
      hole: 12,
      outcomes: { birdie: 0, bogey: 1, double: 5, par: 0 },
      par: 3,
      rank: 1,
      scores: 6,
      strokeIndex: 16,
    });
    // SI 1 in second place is about as printed.
    expect(hole(holes, 4)).toMatchObject({ average: 1, differs: null, outcomes: { bogey: 6 }, rank: 2 });
  });

  it("has the averages and the order of the live board", () => {
    const field = [...cards(3, { 1: 1, 7: 2, 9: -1 }), ...cards(4, { 2: 1, 7: 1, 16: 3 }), card("x", { 7: "x" }, { base: 1 })];
    const shared = holeAverages(rules, field)!;
    const holes = hardestFirst(analyseHoles(rules, field));
    expect(holes.map((item) => [item.hole, item.rank, item.average])).toEqual(shared.map((row) => [row.hole, row.rank, row.average]));
  });

  it("keeps the printed order between holes that played the same", () => {
    const holes = analyseHoles(rules, cards(5));
    expect(holes.map((item) => item.rank)).toEqual(rules.strokeIndex);
    expect(holes.every((item) => item.differs === null)).toBe(true);
  });

  it("counts eagles as birdie or better and triples as double or worse", () => {
    const { outcomes } = hole(analyseHoles(rules, [card("a", { 4: -2 }), card("b", { 4: -1 }), card("c"), card("d", { 4: 1 }), card("e", { 4: 5 })]), 4);
    expect(outcomes).toEqual({ birdie: 2, bogey: 1, double: 1, par: 1 });
  });

  it("counts a pickup as double or worse and leaves it out of the average", () => {
    const holes = analyseHoles(rules, [...cards(5, { 7: 1 }), card("x", { 7: "x" })]);
    expect(hole(holes, 7)).toMatchObject({ average: 1, cards: 6, outcomes: { bogey: 5, double: 1 }, scores: 5 });
  });

  it("does not count an empty hole anywhere", () => {
    const holes = analyseHoles(rules, [...cards(5), card("x", { 18: null })]);
    expect(hole(holes, 18)).toMatchObject({ cards: 5, outcomes: { birdie: 0, bogey: 0, double: 0, par: 5 }, scores: 5 });
  });

  it("gives a hole nobody finished no average and no place, and compares nothing with the SI then", () => {
    const holes = analyseHoles(rules, cards(6, { 12: 3, 16: "x" }));
    expect(hole(holes, 16)).toMatchObject({ average: null, cards: 6, outcomes: { double: 6 }, rank: null, scores: 0 });
    expect(hole(holes, 12)).toMatchObject({ differs: null, rank: 1 });
    expect(hardestFirst(holes)).toHaveLength(17);
    expect(analyseHoles(rules, [])[0]).toMatchObject({ average: null, cards: 0, rank: null });
  });

  it("averages a small field without ranking its holes", () => {
    const holes = analyseHoles(rules, [card("a", { 5: 2 }), card("b", { 5: 1 }), card("c", { 5: 1 })]);
    expect(hole(holes, 5)).toMatchObject({ average: 1.33, differs: null, rank: null, scores: 3 });
  });

  it("measures everybody against the par of their own tee", () => {
    // Five strokes on hole 1: one over from the white tee, level from the red one.
    const holes = analyseHoles(rules, [card("a", { 1: 1 }), card("b", { 1: 1 }, { tee: red })]);
    expect(hole(holes, 1)).toMatchObject({ average: 0.5, outcomes: { bogey: 1, par: 1 }, par: 4, strokeIndex: 7 });
  });

  it("prints the par and SI of the tee a whole field played from", () => {
    const ladies = cards(5, { 1: 1 }, { tee: red });
    expect(hole(analyseHoles(rules, ladies), 1)).toMatchObject({ average: 0, par: 5, strokeIndex: 12 });
    expect(printedRules(rules, ladies).teeName).toBe("ทีแดง");
    expect(printedRules(rules, [...ladies, card("a")]).teeName).toBe("ทีขาว");
    expect(printedRules(rules, []).teeName).toBe("ทีขาว");
  });
});

describe("holesFinding", () => {
  const finding = (field: PlayerInput[]) => holesFinding(analyseHoles(rules, field));

  it("names the hole that played harder than printed", () => {
    expect(finding(cards(6, { 12: 2 }))).toBe("หลุม 12 ยากกว่าที่สนามกำหนด เป็น SI 16 แต่ยากเป็นอันดับ 1");
  });

  it("names several, the clearest first", () => {
    expect(finding(cards(6, { 12: 2, 16: 3 }))).toBe("หลุม 16 และ 12 ยากกว่าที่สนามกำหนด หลุม 16 เป็น SI 18 แต่ยากเป็นอันดับ 1");
  });

  it("names an easy one when none was harder", () => {
    expect(finding(cards(6, { 4: 0 }, { base: 1 }))).toBe("หลุม 4 ง่ายกว่าที่สนามกำหนด เป็น SI 1 แต่ยากเป็นอันดับ 18");
  });

  it("says so when the course played as printed", () => {
    expect(finding(cards(6, { 4: 2 }))).toBe("ความยากใกล้เคียงกับที่สนามกำหนด ยากที่สุดคือหลุม 4 เฉลี่ย +2.00");
  });

  it("does not judge from a few scores", () => {
    expect(finding(cards(4, { 12: 2 }))).toBe("สกอร์ยังน้อย ยังบอกไม่ได้ว่าหลุมไหนยาก");
    expect(finding(cards(5, { 12: 2, 16: "x" }))).toBe("ในหลุมที่มีสกอร์พอ ยากที่สุดคือหลุม 12 เฉลี่ย +2.00");
  });
});

describe("analyseRound", () => {
  const round = (own: PlayerInput, others: PlayerInput[]) => analyseRound(rules, own, analyseHoles(rules, [own, ...others]));

  it("adds up the card and its nines, and averages the par 3s, 4s and 5s", () => {
    // Par 3s are 3 7 12 16, par 5s are 4 9 13 18.
    const result = round(card("a", { 3: 1, 4: -1, 7: 2, 9: 1, 10: 1, 18: 2 }), []);
    expect(result).toMatchObject({ back: 39, front: 39, outcomes: { birdie: 1, bogey: 3, double: 2, par: 12 }, toPar: 6, total: 78 });
    expect(result.byPar).toEqual({ 3: 0.75, 4: 0.1, 5: 0.5 });
  });

  it("shows on which holes strokes were won and lost against the average", () => {
    const own = card("a", { 1: -1, 2: 2, 5: 1 });
    const result = round(own, [card("b", { 1: 1, 5: 1 }), card("c", { 1: 1, 5: 1 }), card("d", { 1: 1, 5: 1 })]);
    // Hole 1: the average is 0.5 over with the own card in it.
    expect(hole(result.holes, 1)).toMatchObject({ average: 0.5, gain: 1.5, over: -1 });
    expect(hole(result.holes, 5)).toMatchObject({ average: 1, gain: 0 });
    expect(result.best.map((item) => item.hole)).toEqual([1]);
    expect(result.worst.map((item) => item.hole)).toEqual([2]);
  });

  it("names three holes at most: equal gains count more on a hard hole, equal losses more on an easy one", () => {
    const good = round(card("a", { 1: -1, 2: -1, 3: -1, 4: -1 }), [card("b")]);
    expect(good.best.map((item) => item.strokeIndex)).toEqual([1, 7, 11]);
    const bad = round(card("a", { 1: 1, 2: 1, 3: 1, 4: 1 }), [card("b")]);
    expect(bad.worst.map((item) => item.strokeIndex)).toEqual([15, 11, 7]);
  });

  it("compares nothing in a field of one", () => {
    const result = round(card("a", { 1: 3 }), []);
    expect(result.holes.every((item) => item.average === null && item.gain === null)).toBe(true);
    expect([result.best, result.worst]).toEqual([[], []]);
    expect(averageRound(rules, [card("a")])).toBeNull();
  });

  it("has no total and no gain where a hole was picked up or left empty", () => {
    const result = round(card("a", { 3: "x", 12: null }), [card("b"), card("c")]);
    expect(result).toMatchObject({ back: null, front: null, outcomes: { double: 1, par: 16 }, toPar: null, total: null });
    expect(hole(result.holes, 3)).toMatchObject({ average: 0, gain: null, over: null, pickedUp: true });
    expect(hole(result.holes, 12)).toMatchObject({ gain: null, pickedUp: false });
    // The three par 3s with a number still count.
    expect(result.byPar[3]).toBe(0);
  });

  it("uses the par of the player's own tee", () => {
    const result = round(card("a", { 1: 1 }, { tee: red }), [card("b", { 1: 1 })]);
    expect(hole(result.holes, 1)).toMatchObject({ gain: 0.5, over: 0, par: 5, strokeIndex: 12, strokes: 5 });
    expect(result.toPar).toBe(0);
  });
});

describe("averageRound", () => {
  it("is the mean player; a card without a total only counts where it has numbers", () => {
    const average = averageRound(rules, [card("a"), card("b", {}, { base: 1 }), card("c", { 1: "x" })])!;
    // The third card has a second nine (36, 45, 36) but no first nine and no total.
    expect(average).toMatchObject({ back: 39, front: 40.5, toPar: 9, total: 81 });
    expect(average.outcomes).toEqual({ birdie: 0, bogey: 6, double: 1 / 3, par: 35 / 3 });
    expect(average.byPar[5]).toBeCloseTo(1 / 3);
  });
});

describe("roundNotes", () => {
  const notes = (own: PlayerInput, others: PlayerInput[]) => {
    const field = [own, ...others];
    return roundNotes(analyseRound(rules, own, analyseHoles(rules, field)), averageRound(rules, field));
  };

  it("says what went better and worse than the average", () => {
    const own = card("a", { 1: 2, 2: 2, 5: 2, 6: 2, 8: 2, 10: 2 });
    expect(notes(own, [card("b", { 4: 2, 9: 2, 13: 2, 18: 2 })])).toEqual({
      strong: ["หลุมพาร์ 5 ดีกว่าค่าเฉลี่ย 1.0 สโตรกต่อหลุม", "ดีกว่าคนอื่นมากที่สุดที่หลุม 4, 13 และ 9"],
      weak: ["หลุมพาร์ 4 เสียมากกว่าค่าเฉลี่ย 0.6 สโตรกต่อหลุม", "เสียให้คนอื่นมากที่สุดที่หลุม 6, 2 และ 8"],
    });
  });

  it("names picked-up holes first", () => {
    expect(notes(card("a", { 7: "x", 12: "x" }), [card("b")]).weak).toEqual(["เก็บลูกที่หลุม 7 และ 12"]);
  });

  it("finds something true and good to say about every card", () => {
    // Worse than the other one everywhere, but with pars.
    expect(notes(card("a", { 1: 0, 2: 0 }, { base: 2 }), [card("b", {}, { base: -1 })]).strong).toEqual(["ทำพาร์หรือดีกว่าได้ 2 หลุม"]);
    expect(notes(card("a", { 3: 1, 7: 1, 12: 1, 16: 1 }, { base: 2 }), []).strong).toEqual(["หลุมพาร์ 3 เสียน้อยที่สุด เฉลี่ย +1.00 ต่อหลุม"]);
  });

  it("looks at the card alone when there is nobody to compare with", () => {
    expect(notes(card("a", { 4: 2, 9: 2 }), [])).toEqual({ strong: ["ทำพาร์หรือดีกว่าได้ 16 หลุม"], weak: ["หลุมพาร์ 5 เสียมากที่สุด เฉลี่ย +1.00 ต่อหลุม"] });
    expect(notes(card("a", { 1: null }), []).weak).toEqual([]);
  });
});

describe("compareRounds", () => {
  it("counts the holes each was better on, against the par they played", () => {
    const field = analyseHoles(rules, []);
    const a = analyseRound(rules, card("a", { 1: 0, 2: -1, 3: 2, 4: "x" }), field);
    const b = analyseRound(rules, card("b", { 1: 1, 5: null }, { tee: red }), field);
    // Hole 1 is level: 4 on the par 4, 5 on the par 5. Holes 4 and 5 have a number on one side only.
    expect(compareRounds(a, b)).toEqual({ better: 1, level: 14, worse: 1 });
  });
});

describe("playerRows", () => {
  const field = [
    card("เอก", { 1: 2 }, { division: "ชาย" }),
    card("บี", { 3: -1 }, { division: "ชาย" }),
    card("หญิงหนึ่ง", {}, { base: 1, division: "หญิง", tee: red }),
    card("ไม่ระบุ", { 1: "x" }, { division: "เดิม" }),
  ];

  it("takes the place from the ranking: within the division when it is split by division", () => {
    const divided = { ...rules, divisions: ["ชาย", "หญิง"], flightBy: "division" as const };
    const rows = playerRows(divided, divided.divisions, field);
    expect(rows.map((row) => [row.name, row.division, row.rank, row.total])).toEqual([
      ["บี", "ชาย", 1, 71],
      ["เอก", "ชาย", 2, 74],
      ["หญิงหนึ่ง", "หญิง", 1, 90],
      ["ไม่ระบุ", NO_DIVISION, null, null],
    ]);
    const engine = computeLeaderboard(divided, field);
    expect(rows.map((row) => row.rank)).toEqual(engine.overall.map((row) => row.flightRank));
  });

  it("uses the overall place otherwise", () => {
    expect(playerRows(rules, [], field).map((row) => [row.rank, row.division])).toEqual([[1, ""], [2, ""], [3, ""], [null, ""]]);
  });

  it("carries the figures the table sorts on", () => {
    expect(playerRows(rules, [], [card("a", { 4: -1, 7: 2 }, { tee: red })])[0]).toEqual({
      back: 36,
      birdie: 2,
      division: "",
      front: 37,
      id: "a",
      name: "a",
      par3: 0.5,
      par4: 0,
      // Holes 1 (par 5 from this tee) and 4 both one under.
      par5: -0.4,
      rank: 1,
      teeName: "ทีแดง",
      total: 73,
    });
  });
});

describe("sortPlayers", () => {
  const rows = playerRows(rules, [], [
    card("ก", { 1: 1 }),
    card("ค", { 1: "x" }),
    card("ข", { 1: 3, 4: -1 }),
  ]);
  const names = (...sort: [Parameters<typeof sortPlayers>[1], boolean]) => sortPlayers(rows, ...sort).map((row) => row.name).join("");

  it("turns round, with the empty values last either way", () => {
    expect(names("total", false)).toBe("กขค");
    expect(names("total", true)).toBe("ขกค");
    expect(names("rank", true)).toBe("ขกค");
  });

  it("keeps the official order between equal values and sorts names in Thai", () => {
    expect(names("birdie", true)).toBe("ขกค");
    expect(names("par3", false)).toBe("กขค");
    expect(names("name", true)).toBe("คขก");
  });
});

describe("scoringProfile", () => {
  const played = (date: string, own: PlayerInput, own_rules = rules) => ({ card: own, date, name: `รอบ ${date}`, rules: own_rules });

  it("puts the rounds of a member together, newest first", () => {
    const short = { ...rules, pars: rules.pars.map(() => 4) };
    const profile = scoringProfile([
      played("2026-03-01", card("a", {}, { base: 1 })),
      played("2026-05-01", card("a", { 1: "x" })),
      // 72 strokes on eighteen par 4s.
      played("2026-04-01", card("a"), short),
    ])!;
    expect(profile.rounds.map((round) => [round.date, round.total, round.toPar])).toEqual([
      ["2026-05-01", null, null],
      ["2026-04-01", 72, 0],
      ["2026-03-01", 90, 18],
    ]);
    expect(profile.average).toMatchObject({ toPar: 9, total: 81 });
    expect(profile.best).toMatchObject({ date: "2026-04-01", toPar: 0 });
  });

  it("takes the latest of two equal best rounds", () => {
    expect(scoringProfile([played("2026-01-01", card("a")), played("2026-02-01", card("a"))])!.best!.date).toBe("2026-02-01");
  });

  it("is null without rounds and has no best round without a complete card", () => {
    expect(scoringProfile([])).toBeNull();
    expect(scoringProfile([played("2026-01-01", card("a", { 5: "x" }))])).toMatchObject({ average: { total: null }, best: null });
  });
});

describe("texts", () => {
  it("formats figures and lists", () => {
    expect([formatPerHole(1.005), formatPerHole(-0.004), formatPerHole(-0.5), formatPerHole(null)]).toEqual(["+1.00", "0.00", "−0.50", "–"]);
    expect([formatMeanToPar(16.26), formatMeanToPar(-0.4), formatMeanToPar(-0.04)]).toEqual(["+16.3", "−0.4", "0.0"]);
    expect([holeList([4]), holeList([4, 12]), holeList([4, 12, 9])]).toEqual(["4", "4 และ 12", "4, 12 และ 9"]);
  });

  it("puts a division the event no longer has with the unspecified ones", () => {
    expect([divisionOf({ division: "ชาย" }, ["ชาย"]), divisionOf({ division: "เดิม" }, ["ชาย"]), divisionOf({ division: "ชาย" }, [])]).toEqual(["ชาย", NO_DIVISION, ""]);
  });
});
