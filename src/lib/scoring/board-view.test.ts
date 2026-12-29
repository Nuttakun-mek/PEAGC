import { describe, expect, it } from "vitest";

import {
  type BoardRow,
  type BoardSource,
  MOVE_SHOWN_MS,
  boardMoves,
  buildBoardView,
  clockText,
  pickSection,
  rankMoves,
  screenPages,
} from "@/lib/scoring/board-view";
import { type CompetitionRules, computeLeaderboard, defaultRules } from "@/lib/scoring/engine";
import { type LiveInput, computeLiveBoard } from "@/lib/scoring/live";

const gross: CompetitionRules = { ...defaultRules, divisions: ["ชาย", "หญิง"], flightBy: "division", format: "stroke_gross", handicapSource: "none" };
const card = (over: number, holes = 18) => gross.pars.map((par, i) => (i < holes ? par + (i < over ? 1 : 0) : null));
const live = (id: string, division: string, over: number, holes = 9, extra: Partial<LiveInput> = {}): LiveInput => ({
  division,
  handicapIndex: null,
  id,
  name: id,
  state: "playing",
  strokes: card(over, holes),
  ...extra,
});

function source(rules: CompetitionRules, players: LiveInput[], extra: Partial<BoardSource> = {}): BoardSource {
  return {
    board: computeLeaderboard(rules, players),
    computedAt: "2027-01-10T03:32:05.000Z",
    groupOf: () => null,
    holes: null,
    live: { board: computeLiveBoard(rules, players), hidden: false },
    official: false,
    playerCount: players.length,
    prizes: [],
    publishedAt: null,
    rules,
    verifiedCount: 0,
    ...extra,
  };
}

describe("buildBoardView", () => {
  const players = [live("a", "ชาย", 2), live("b", "ชาย", 2), live("c", "ชาย", 4), live("d", "หญิง", 3), live("e", "หญิง", 0, 0, { state: "not_started" })];

  it("puts each division first and the mixed ranking last", () => {
    const view = buildBoardView(source(gross, players));
    expect(view.mode).toBe("live");
    expect(view.sections.map((section) => [section.key, section.label, section.rows.length, section.screen])).toEqual([
      ["ชาย", "ชาย", 3, true],
      ["หญิง", "หญิง", 2, true],
      ["all", "รวม", 5, false],
    ]);
    // Ranked within the division, not over the whole field.
    expect(view.sections[1].rows[0]).toMatchObject({ id: "d", rank: 1, value: "+3", valueLabel: "เทียบพาร์" });
    expect(view.sections[2].rows.find((row) => row.id === "d")).toMatchObject({ detail: "หญิง", rank: 3 });
  });

  it("marks shared ranks", () => {
    const men = buildBoardView(source(gross, players)).sections[0].rows;
    expect(men.map((row) => [row.id, row.rank, row.tied])).toEqual([["a", 1, true], ["b", 1, true], ["c", 3, false]]);
  });

  it("keeps the whole field first for handicap flights", () => {
    const flights: CompetitionRules = { ...defaultRules, flights: [{ maxHandicap: 12, minHandicap: 0, name: "A" }], format: "stroke_gross", handicapSource: "none" };
    const view = buildBoardView(source(flights, [live("a", "", 1, 9, { handicapIndex: 5 })]));
    expect(view.sections.map((section) => section.label)).toEqual(["รวม", "ไฟลท์ A"]);
    expect(view.sections[0].rows[0].detail).toBe("ไฟลท์ A");
  });

  it("shows one plain list when nothing splits the field, or only one division has players", () => {
    expect(buildBoardView(source({ ...gross, flightBy: "handicap" }, players)).sections.map((section) => section.key)).toEqual(["all"]);
    expect(buildBoardView(source(gross, players.slice(0, 2))).sections.map((section) => section.key)).toEqual(["ชาย"]);
  });

  it("tells two players with the same short name apart by group", () => {
    const twins = [live("a", "ชาย", 1, 9, { name: "สมชาย ก." }), live("b", "ชาย", 2, 9, { name: "สมชาย ก." }), live("c", "ชาย", 3)];
    const rows = buildBoardView(source(gross, twins, { groupOf: (id) => (id === "a" ? 1 : 4) })).sections[0].rows;
    expect(rows.map((row) => row.detail)).toEqual(["ก๊วน 1", "ก๊วน 4", ""]);
  });

  it("has no total after a pickup in stroke play", () => {
    const pickups = card(0).map((_, i) => i === 3);
    const strokes = card(0, 9).map((value, i) => (i === 3 ? null : value));
    const row = buildBoardView(source(gross, [live("a", "ชาย", 0, 9, { pickups, strokes })])).sections[0].rows[0];
    expect(row).toMatchObject({ rank: null, value: "–", valueLabel: "ไม่มีสกอร์รวม" });
  });

  it("gives nothing away while staff hide the standings", () => {
    const holes = [{ average: 1, hole: 1, par: 4, players: 9, rank: 1, strokeIndex: 7 }];
    const view = buildBoardView(source(gross, players, { holes, live: { board: null, hidden: true } }));
    expect(view).toMatchObject({ holes: null, mode: "hidden", sections: [] });
  });

  it("shows confirmed cards with their totals, and the published result", () => {
    const finished = [live("a", "ชาย", 2, 18, { state: "verified" }), live("b", "หญิง", 5, 18, { state: "verified" })];
    const verified = buildBoardView(source(gross, finished, { live: null }));
    expect(verified.mode).toBe("verified");
    expect(verified.sections[0].rows[0]).toMatchObject({ progress: null, value: "74", valueLabel: "สกอร์รวม (Gross)" });
    expect(buildBoardView(source(gross, finished, { live: null, official: true, publishedAt: "2027-01-10T09:00:00Z" })).mode).toBe("official");
  });
});

describe("pickSection", () => {
  it("falls back to the first section", () => {
    const { sections } = buildBoardView(source(gross, [live("a", "ชาย", 1), live("b", "หญิง", 1)]));
    expect(pickSection(sections, "หญิง")?.label).toBe("หญิง");
    expect(pickSection(sections, "B")?.label).toBe("ชาย");
    expect(pickSection([], "x")).toBeNull();
  });
});

const row = (id: string, rank: number | null, started = true): BoardRow => ({
  confirmed: false,
  detail: "",
  id,
  name: id,
  progress: null,
  rank,
  started,
  tied: false,
  value: "E",
  valueLabel: "เทียบพาร์",
});

describe("rankMoves", () => {
  it("says how many places, up or down", () => {
    const moves = rankMoves([row("a", 1), row("b", 2), row("c", 3), row("d", null)], [row("c", 1), row("a", 2), row("b", 3), row("d", 4)], {}, 1000);
    expect(moves).toEqual({ a: { at: 1000, by: -1 }, b: { at: 1000, by: -1 }, c: { at: 1000, by: 2 } });
  });

  it("keeps a move for a while, then lets it go", () => {
    const rows = [row("a", 1)];
    const shown = { a: { at: 1000, by: 1 } };
    expect(rankMoves(rows, rows, shown, 1000 + MOVE_SHOWN_MS - 1)).toEqual(shown);
    expect(rankMoves(rows, rows, shown, 1000 + MOVE_SHOWN_MS)).toEqual({});
  });

  it("follows every section by itself", () => {
    const section = (key: string, rows: BoardRow[]) => ({ key, label: key, rows, screen: true });
    const before = [section("ชาย", [row("a", 1), row("b", 2)]), section("all", [row("a", 1), row("b", 5)])];
    const after = [section("ชาย", [row("b", 1), row("a", 2)]), section("all", [row("a", 1), row("b", 2)]), section("หญิง", [row("c", 1)])];
    expect(boardMoves(before, after, {}, 1000)).toEqual({ all: { b: { at: 1000, by: 3 } }, "ชาย": { a: { at: 1000, by: -1 }, b: { at: 1000, by: 1 } }, "หญิง": {} });
  });
});

describe("screenPages", () => {
  const rows = (count: number, started = true) => Array.from({ length: count }, (_, i) => row(`p${i}`, i + 1, started));

  it("fills one page after the other, division by division", () => {
    const pages = screenPages(
      [
        { key: "ชาย", label: "ชาย", rows: rows(12), screen: true },
        { key: "หญิง", label: "หญิง", rows: rows(3), screen: true },
        { key: "all", label: "รวม", rows: rows(15), screen: false },
      ],
      10,
    );
    expect(pages.map((page) => [page.label, page.page, page.pages, page.rows.length])).toEqual([["ชาย", 1, 2, 10], ["ชาย", 2, 2, 2], ["หญิง", 1, 1, 3]]);
  });

  it("leaves out players who have not started, unless nobody has", () => {
    const mixed = [...rows(2), row("late", null, false)];
    expect(screenPages([{ key: "a", label: "a", rows: mixed, screen: true }], 10)[0].rows).toHaveLength(2);
    expect(screenPages([{ key: "a", label: "a", rows: rows(3, false), screen: true }], 10)[0].rows).toHaveLength(3);
    expect(screenPages([{ key: "a", label: "a", rows: [], screen: true }], 10)).toHaveLength(1);
  });
});

describe("clockText", () => {
  it("writes Bangkok time with seconds", () => {
    expect(clockText("2027-01-10T03:32:05.000Z")).toBe("10:32:05 น.");
    expect(clockText("2027-01-10T18:00:00Z")).toBe("01:00:00 น.");
    expect(clockText("nope")).toBe("–");
  });
});
