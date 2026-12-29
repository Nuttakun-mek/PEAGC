// The end result as the results pages show it: one table per division (or flight), and which number
// the competition is ranked on. Pure; the staff page, the public page and the tests share it.

import type { CompetitionRules, Leaderboard, PlayerResult, ScoringFormat } from "../scoring/engine";

type RankedOn = {
  /** Heading of an extra column, where the ranking counts something else than the total. */
  heading?: string;
  /** The name the leaderboard uses. */
  label: string;
  of: (row: Pick<PlayerResult, "gross" | "net" | "points">) => number | null;
};

/** The number each format ranks on. */
export const rankedOn: Record<ScoringFormat, RankedOn> = {
  stableford: { heading: "แต้ม", label: "สเตเบิลฟอร์ด", of: (row) => row.points },
  stroke_gross: { label: "สกอร์รวม", of: (row) => row.gross },
  stroke_net: { heading: "สุทธิ", label: "สกอร์สุทธิ", of: (row) => row.net },
  system36: { heading: "สุทธิ", label: "สกอร์สุทธิ", of: (row) => row.net },
};

/** One line of a results table. The public page sends it to the browser: only what everybody may see. */
export type ResultsRow = {
  back: number | null;
  front: number | null;
  groupNo: number | null;
  name: string;
  /** Place in the official order, from 1. The order to start with, and what decides between equal values. */
  order: number;
  /** Equal after countback = the same number; null without a complete card. */
  rank: number | null;
  /** Net score or points; null where the total itself is what counts. */
  score: number | null;
  total: number | null;
};

export type ResultsGroup = {
  /** "ชาย", "ไฟลท์ A"; "" = everybody together. */
  name: string;
  rows: ResultsRow[];
};

/** Strokes on nine holes, or null while one of them has no number. */
function nine(strokes: (number | null)[], from: number) {
  const holes = strokes.slice(from, from + 9);
  return holes.includes(null) ? null : holes.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

/** `person` says what name to show and which group they played in, so the public page can shorten names. */
export function resultsGroups(
  rules: Pick<CompetitionRules, "flightBy" | "format">,
  board: Leaderboard,
  person: (row: PlayerResult) => { groupNo: number | null; name: string },
): ResultsGroup[] {
  const { heading, of } = rankedOn[rules.format];
  const toRows = (players: PlayerResult[], place: "flightRank" | "rank") =>
    players.map((row, index) => ({
      ...person(row),
      back: nine(row.strokes, 9),
      front: nine(row.strokes, 0),
      order: index + 1,
      rank: row[place],
      score: heading ? of(row) : null,
      total: row.gross,
    }));
  if (!board.flights.length) return board.overall.length ? [{ name: "", rows: toRows(board.overall, "rank") }] : [];
  return board.flights.map((flight) => ({
    name: rules.flightBy === "division" ? flight.name : `ไฟลท์ ${flight.name}`,
    rows: toRows(flight.players, "flightRank"),
  }));
}

export type ResultsColumn = Exclude<keyof ResultsRow, "order">;

/** Empty values stay at the bottom either way; equal values keep the official order. */
export function sortResults(rows: ResultsRow[], column: ResultsColumn, descending: boolean): ResultsRow[] {
  const direction = descending ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a[column];
    const y = b[column];
    if (x === null || y === null) return Number(x === null) - Number(y === null) || a.order - b.order;
    const difference = typeof x === "string" ? x.localeCompare(String(y), "th") : x - Number(y);
    return difference * direction || a.order - b.order;
  });
}

/** Same people, same places, same numbers: the announced result still matches the confirmed cards. */
export function sameResults(announced: Pick<Leaderboard, "overall">, now: Pick<Leaderboard, "overall">) {
  if (announced.overall.length !== now.overall.length) return false;
  const current = new Map(now.overall.map((row) => [row.id, row]));
  return announced.overall.every((row) => {
    const other = current.get(row.id);
    return Boolean(other) && other!.rank === row.rank && other!.gross === row.gross && other!.score === row.score;
  });
}
