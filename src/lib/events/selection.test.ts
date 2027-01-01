import { describe, expect, it } from "vitest";

import { NO_DIVISION, computeLeaderboard, defaultRules } from "../scoring/engine";

import {
  type CardState,
  type ResultsState,
  type SavedSelection,
  type SelectionCandidate,
  buildSelection,
  countChoices,
  differsFromSuggestion,
  isSelectionResult,
  selectionChanges,
  selectionChecks,
  selectionRows,
  startingChoices,
  suggestedChoices,
  tieText,
} from "./selection";

const person = (id: string, overallRank: number | null, overrides: Partial<SelectionCandidate> = {}): SelectionCandidate => ({
  card: overallRank === null ? "none" : "ranked",
  division: "ชาย",
  groupNo: 1,
  id,
  isMember: true,
  name: id,
  overallRank,
  score: overallRank === null ? null : String(70 + overallRank),
  ...overrides,
});

const suggestions = (people: SelectionCandidate[], main: number, reserve: number) =>
  buildSelection(people, ["ชาย"], { ชาย: { main, reserve } })[0].ranked.map((row) => [row.id, row.rank, row.suggestion]);

describe("the suggestion", () => {
  it("takes the first n, the next m, and nobody after that", () => {
    expect(suggestions([person("c", 3), person("a", 1), person("d", 4), person("b", 2)], 2, 1)).toEqual([
      ["a", 1, "selected"],
      ["b", 2, "selected"],
      ["c", 3, "reserve"],
      ["d", 4, "not_selected"],
    ]);
  });

  it("ranks inside each division from one overall ranking", () => {
    const [men, women] = buildSelection(
      [person("m1", 1), person("w1", 2, { division: "หญิง" }), person("m2", 3), person("w2", 4, { division: "หญิง" })],
      ["ชาย", "หญิง"],
      { ชาย: { main: 1, reserve: 0 }, หญิง: { main: 1, reserve: 1 } },
    );
    expect(men.ranked.map((row) => [row.id, row.rank, row.suggestion])).toEqual([["m1", 1, "selected"], ["m2", 2, "not_selected"]]);
    expect(women.ranked.map((row) => [row.id, row.rank, row.suggestion])).toEqual([["w1", 1, "selected"], ["w2", 2, "reserve"]]);
  });

  it("gives the same places as the engine's own division ranking, countback included", () => {
    const card = (extra: Record<number, number>) => defaultRules.pars.map((par, i) => par + (extra[i] ?? 0));
    const rules = { ...defaultRules, divisions: ["ชาย", "หญิง"], flightBy: "division" as const, format: "stroke_gross" as const, handicapSource: "none" as const };
    const inputs = [
      { division: "ชาย", handicapIndex: null, id: "front", name: "front", strokes: card({ 0: 1 }) }, // +1 on hole 1: better back nine
      { division: "ชาย", handicapIndex: null, id: "back", name: "back", strokes: card({ 17: 1 }) },
      { division: "หญิง", handicapIndex: null, id: "lady", name: "lady", strokes: card({}) },
      { division: "ชาย", handicapIndex: null, id: "short", name: "short", strokes: card({}).map((value, i) => (i > 15 ? null : value)) },
    ];
    const board = computeLeaderboard(rules, inputs);
    const candidates = inputs.map((input) => {
      const row = board.overall.find((item) => item.id === input.id)!;
      return person(input.id, row.rank, { card: row.rank === null ? "incomplete" : "ranked", division: input.division });
    });
    const [men, women] = buildSelection(candidates, ["ชาย", "หญิง"], { ชาย: { main: 1, reserve: 1 }, หญิง: { main: 1, reserve: 0 } });
    expect(men.ranked.map((row) => [row.id, row.rank, row.suggestion])).toEqual([["front", 1, "selected"], ["back", 2, "reserve"]]);
    expect(men.ranked.map((row) => row.rank)).toEqual(board.flights[0].players.filter((row) => row.flightRank).map((row) => row.flightRank));
    expect(men.unranked.map((row) => row.id)).toEqual(["short"]);
    expect(women.ranked.map((row) => [row.id, row.rank])).toEqual([["lady", 1]]);
  });

  it("without divisions there is one list for everybody", () => {
    const [all, ...rest] = buildSelection([person("a", 1, { division: null }), person("b", 2, { division: "ชาย" })], [], { "": { main: 1, reserve: 0 } });
    expect(rest).toEqual([]);
    expect(all.name).toBe("");
    expect(all.ranked.map((row) => row.suggestion)).toEqual(["selected", "not_selected"]);
  });

  it("lists people without a division apart and suggests nothing for them", () => {
    const groups = buildSelection([person("a", 1), person("x", 2, { division: null }), person("y", 3, { division: "จูเนียร์" })], ["ชาย"], { ชาย: { main: 1, reserve: 0 } });
    expect(groups.map((group) => group.key)).toEqual(["ชาย", NO_DIVISION]);
    expect(groups[1].ranked.map((row) => [row.id, row.rank, row.suggestion])).toEqual([["x", 1, null], ["y", 2, null]]);
  });

  it("suggests nothing while the number of places is not set", () => {
    expect(suggestions([person("a", 1), person("b", 1)], 0, 0)).toEqual([["a", 1, null], ["b", 1, null]]);
    expect(buildSelection([person("a", 1), person("b", 1)], ["ชาย"], {})[0].ties).toEqual([]);
  });

  it("never picks people without a complete confirmed card, and sorts them by what is missing", () => {
    const states: [string, CardState][] = [["gone", "absent"], ["empty", "none"], ["sent", "waiting"], ["part", "incomplete"]];
    const [men] = buildSelection([person("a", 1), ...states.map(([id, card]) => person(id, null, { card }))], ["ชาย"], { ชาย: { main: 3, reserve: 2 } });
    expect(men.ranked.map((row) => row.id)).toEqual(["a"]);
    expect(men.unranked.map((row) => row.id)).toEqual(["part", "sent", "empty", "gone"]);
    expect(suggestedChoices([men])).toEqual({ a: "selected" });
  });
});

describe("a tie where the places run out", () => {
  const cut = (people: SelectionCandidate[], main: number, reserve: number) => buildSelection(people, ["ชาย"], { ชาย: { main, reserve } })[0];

  it("is left to the committee", () => {
    const men = cut([person("a", 1), person("b", 2), person("c", 2), person("d", 4)], 2, 0);
    expect(men.ranked.map((row) => [row.id, row.rank, row.suggestion, row.tiedAtCut])).toEqual([
      ["a", 1, "selected", false],
      ["b", 2, null, true],
      ["c", 2, null, true],
      ["d", 4, "not_selected", false],
    ]);
    expect(men.ties).toEqual([{ ids: ["b", "c"], main: 1, rank: 2, reserve: 0 }]);
    expect(tieText(men.ties[0])).toBe("อันดับ 2 เท่ากัน 2 คน แต่เหลือตัวจริง 1 ที่");
  });

  it("counts the places of both kinds when it runs across both", () => {
    const men = cut([person("a", 1), person("b", 1), person("c", 1), person("d", 4)], 1, 1);
    expect(men.ties).toEqual([{ ids: ["a", "b", "c"], main: 1, rank: 1, reserve: 1 }]);
    expect(tieText(men.ties[0])).toBe("อันดับ 1 เท่ากัน 3 คน แต่เหลือตัวจริง 1 ที่ และตัวสำรอง 1 ที่");
    expect(men.ranked.map((row) => row.suggestion)).toEqual([null, null, null, "not_selected"]);
  });

  it("does not matter when everybody level gets the same answer", () => {
    expect(cut([person("a", 1), person("b", 1), person("c", 3)], 2, 1).ties).toEqual([]);
    expect(cut([person("a", 1), person("b", 2), person("c", 2)], 1, 2).ties).toEqual([]);
    expect(cut([person("a", 1), person("b", 2), person("c", 2)], 1, 0).ties).toEqual([]);
  });

  it("does not matter when there are places left for everybody", () => {
    const men = cut([person("a", 1), person("b", 1)], 6, 2);
    expect(men.ties).toEqual([]);
    expect(men.ranked.map((row) => row.suggestion)).toEqual(["selected", "selected"]);
  });

  it("splits a tie between the last main and the first reserve place", () => {
    const men = cut([person("a", 1), person("b", 1)], 1, 1);
    expect(men.ties).toEqual([{ ids: ["a", "b"], main: 1, rank: 1, reserve: 1 }]);
  });
});

describe("the choices of staff", () => {
  const divisions = buildSelection([person("a", 1), person("b", 2), person("c", 3), person("n", null)], ["ชาย"], { ชาย: { main: 1, reserve: 1 } });

  it("start as the suggestion, and as what was saved once something was", () => {
    expect(startingChoices(divisions, {})).toEqual({ a: "selected", b: "reserve", c: "not_selected" });
    expect(startingChoices(divisions, { b: { result: "selected" } })).toEqual({ a: null, b: "selected", c: null, n: null });
  });

  it("are marked where they differ from the suggestion", () => {
    expect(differsFromSuggestion("reserve", "selected")).toBe(true);
    expect(differsFromSuggestion("reserve", "reserve")).toBe(false);
    // Nothing suggested, or nothing decided: nothing to compare.
    expect(differsFromSuggestion(null, "selected")).toBe(false);
    expect(differsFromSuggestion("selected", null)).toBe(false);
  });

  it("are counted per division", () => {
    expect(countChoices(divisions[0], { a: "selected", b: "selected", c: "not_selected" })).toEqual({ not_selected: 1, reserve: 0, selected: 2, undecided: 1 });
  });

  it("only take the three known results", () => {
    expect(isSelectionResult("reserve")).toBe(true);
    expect(isSelectionResult("")).toBe(false);
    expect(isSelectionResult("winner")).toBe(false);
  });
});

describe("two people with the form open", () => {
  const choice = (result: SavedSelection["result"] | null, note: string | null = null) => ({ note, result });
  const stored = (result: SavedSelection["result"], note: string | null = null) => ({ note, position: 1, result });
  const opened = { a: choice("selected"), b: choice("reserve"), c: choice("reserve", "เดิม") };
  const posted = new Map([["a", choice("selected")], ["b", choice("selected")], ["c", choice("reserve", "ใหม่")]]);

  it("a line left alone does not undo what a colleague saved meanwhile", () => {
    const saved = new Map([["a", stored("reserve")], ["b", stored("reserve")], ["c", stored("reserve", "เดิม")]]);
    expect([...selectionChanges(posted, opened, saved).keys()]).toEqual(["b", "c"]);
  });

  it("the first save takes the whole list, the untouched suggestions too", () => {
    expect(selectionChanges(posted, opened, new Map()).size).toBe(3);
    expect(selectionChanges(posted, {}, new Map([["a", stored("selected")]])).size).toBe(3);
  });
});

describe("the rows to save", () => {
  const divisions = buildSelection(
    [person("a", 1), person("b", 2), person("c", 3), person("d", 4), person("n", null), person("w1", 5, { division: "หญิง" })],
    ["ชาย", "หญิง"],
    { ชาย: { main: 1, reserve: 2 }, หญิง: { main: 1, reserve: 0 } },
  );
  const change = (result: SavedSelection["result"] | null, note: string | null = null) => ({ note, result });

  it("number main and reserve in rank order, per division, people without a rank last", () => {
    const rows = selectionRows(
      divisions,
      new Map(),
      new Map([["n", change("reserve")], ["a", change("selected")], ["d", change("reserve")], ["b", change("reserve")], ["c", change("not_selected", "ซ้อมต่อ")], ["w1", change("selected")]]),
    );
    expect(rows).toEqual([
      { note: null, position: 1, registration_id: "a", result: "selected" },
      { note: null, position: 1, registration_id: "b", result: "reserve" },
      { note: "ซ้อมต่อ", position: null, registration_id: "c", result: "not_selected" },
      { note: null, position: 2, registration_id: "d", result: "reserve" },
      { note: null, position: 3, registration_id: "n", result: "reserve" },
      { note: null, position: 1, registration_id: "w1", result: "selected" },
    ]);
  });

  const saved = new Map<string, SavedSelection>([
    ["a", { note: null, position: 1, result: "selected" }],
    ["b", { note: "มาซ้อมวันเสาร์", position: 1, result: "reserve" }],
    ["c", { note: null, position: 2, result: "reserve" }],
  ]);

  it("leave out everybody who stays as stored", () => {
    expect(selectionRows(divisions, saved)).toEqual([]);
    expect(selectionRows(divisions, saved, new Map([["a", change("selected")]]))).toEqual([]);
  });

  it("move the next reserve up, and keep the note of people nobody touched", () => {
    expect(selectionRows(divisions, saved, new Map([["b", change("not_selected")]]))).toEqual([
      { note: null, position: null, registration_id: "b", result: "not_selected" },
      { note: null, position: 1, registration_id: "c", result: "reserve" },
    ]);
    expect(selectionRows(divisions, saved, new Map([["a", change("reserve")]]))).toEqual([
      { note: null, position: 1, registration_id: "a", result: "reserve" },
      { note: "มาซ้อมวันเสาร์", position: 2, registration_id: "b", result: "reserve" },
      { note: null, position: 3, registration_id: "c", result: "reserve" },
    ]);
  });

  it("clear a person set back to undecided, and somebody who left the event", () => {
    const withGone = new Map(saved).set("gone", { note: "เดิม", position: 2, result: "selected" });
    expect(selectionRows(divisions, withGone, new Map([["c", change(null, "หาย")]]))).toEqual([
      { note: null, position: null, registration_id: "c", result: null },
      { note: null, position: null, registration_id: "gone", result: null },
    ]);
  });
});

describe("the check list", () => {
  const divisions = buildSelection(
    [person("a", 1), person("b", 2, { isMember: false }), person("late", null, { card: "waiting" }), person("off", null, { card: "absent" })],
    ["ชาย"],
    { ชาย: { main: 1, reserve: 1 } },
  );
  const check = (choices: Record<string, "selected" | "reserve" | "not_selected" | null>, overrides: { requireClubMember?: boolean; results?: ResultsState } = {}) =>
    Object.fromEntries(
      selectionChecks({ choices, divisions, requireClubMember: true, results: "published", ...overrides }).map((item) => [item.key, [item.ok, item.text]]),
    );

  it("says what is still open", () => {
    expect(check({ a: "selected" }, { results: "unpublished" })).toEqual({
      cards: [false, "ยังไม่ยืนยันการ์ด 1 จาก 3 คน อันดับอาจเปลี่ยนเมื่อยืนยันครบ"],
      decided: [false, "ยังไม่ตัดสิน 3 คน คนกลุ่มนี้จะยังไม่เห็นผลของตัวเอง"],
      members: [true, "คนที่เลือกเป็นสมาชิกชมรมครบแล้ว"],
      places: [false, "ชาย ตัวสำรองขาด 1 คน"],
      results: [false, "ยังไม่ประกาศผลคะแนน ผู้สมัครจะเห็นผลคัดเลือกก่อนเห็นอันดับของตัวเอง"],
    });
  });

  it("names chosen people who are not in the club yet, only when the event asks for it", () => {
    const choices = { a: "reserve", b: "selected", late: "not_selected", off: "not_selected" } as const;
    expect(check(choices).members).toEqual([false, "ยังไม่เป็นสมาชิกชมรม 1 คน: b"]);
    expect(check(choices).places).toEqual([true, "จำนวนครบตามที่ตั้งไว้"]);
    expect(check(choices).decided).toEqual([true, "ตัดสินครบทุกคนแล้ว"]);
    expect(check(choices, { requireClubMember: false }).members).toBeUndefined();
  });

  it("says when more people are chosen than there are places", () => {
    expect(check({ a: "selected", b: "selected", late: "reserve", off: "reserve" }).places).toEqual([false, "ชาย ตัวจริงเกิน 1 คน · ชาย ตัวสำรองเกิน 1 คน"]);
  });

  it("says when cards changed after the leaderboard was announced", () => {
    expect(check({}, { results: "outdated" }).results).toEqual([false, "ผลคะแนนที่ประกาศไว้ไม่ตรงกับการ์ดล่าสุด ประกาศผลใหม่ในหน้าสกอร์ก่อน"]);
  });

  it("shortens a long list of names", () => {
    const many = buildSelection(["ก", "ข", "ค", "ง", "จ", "ฉ"].map((name, i) => person(name, i + 1, { isMember: false })), [], { "": { main: 6, reserve: 0 } });
    const [members] = selectionChecks({
      choices: Object.fromEntries(many[0].ranked.map((row) => [row.id, "selected" as const])),
      divisions: many,
      requireClubMember: true,
      results: "published",
    }).filter((item) => item.key === "members");
    expect(members.text).toBe("ยังไม่เป็นสมาชิกชมรม 6 คน: ก, ข, ค, ง และอีก 2 คน");
  });
});
