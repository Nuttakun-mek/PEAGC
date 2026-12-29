// The public leaderboard as the pages show it: sections per division or flight, ready-made texts,
// ties and moves. Pure. The server builds one of these for everybody (first paint and the address the
// open pages ask every ten seconds), so it holds nothing a visitor may not see.

import { type CompetitionRules, type Leaderboard, type PlayerResult, type ScoringFormat, NO_DIVISION, usesDoublePeoria, usesSystem36 } from "./engine";
import { formatHandicap } from "./handicap";
import type { HoleAverage } from "./hole-difficulty";
import { type LiveBoard, type LiveMetric, type LiveRow, formatLiveValue, liveMetricLabels, liveProgress } from "./live";

export type PublicPrize = { id: string; title: string; winner: string };

/** Section key of the ranking over everybody (`?flight=all`). */
export const ALL_KEY = "all";

export type BoardMode =
  /** Published result. */
  | "official"
  /** Groups keep score on their phones: standings while they play. */
  | "live"
  /** Staff enter the cards: ranking of the cards confirmed so far. */
  | "verified"
  /** Staff keep the standings to themselves until the result is announced. */
  | "hidden";

export type BoardRow = {
  confirmed: boolean;
  /** "ทีแดง · แต้มต่อ (HC) 12.4": what tells players apart or explains the figure. */
  detail: string;
  id: string;
  name: string;
  /** "เล่นแล้ว 12 หลุม"; null where every row is a finished card. */
  progress: string | null;
  rank: number | null;
  started: boolean;
  /** Somebody else has the same rank. */
  tied: boolean;
  value: string;
  valueLabel: string;
};

export type BoardSection = {
  key: string;
  label: string;
  rows: BoardRow[];
  /** Shown on the clubhouse screen (which leaves out the mixed ranking of separate divisions). */
  screen: boolean;
};

export type BoardView = {
  computedAt: string;
  format: ScoringFormat;
  holes: HoleAverage[] | null;
  mode: BoardMode;
  playerCount: number;
  prizes: PublicPrize[];
  publishedAt: string | null;
  sections: BoardSection[];
  verifiedCount: number;
};

/** The value players look at first, per format. */
function mainScore(rules: CompetitionRules, row: PlayerResult) {
  if (rules.format === "stableford") return { label: "สเตเบิลฟอร์ด", value: row.points };
  if (rules.format === "stroke_gross") return { label: "สกอร์รวม (Gross)", value: row.gross };
  return { label: "สกอร์สุทธิ (Net)", value: row.net };
}

function resultDetail(rules: CompetitionRules, row: PlayerResult) {
  const parts: string[] = [];
  if (row.teeName) parts.push(row.teeName);
  if (rules.format !== "stroke_gross" && row.gross !== null) parts.push(`สกอร์รวม ${row.gross}`);
  if (usesSystem36(rules) || usesDoublePeoria(rules)) {
    const handicap = row.cardHandicap ?? row.s36Handicap;
    if (handicap !== null && handicap !== undefined) parts.push(`แต้มต่อจากการ์ด ${handicap}`);
  } else if (rules.format !== "stroke_gross" && row.handicapIndex !== null) {
    parts.push(`แต้มต่อ (HC) ${formatHandicap(row.handicapIndex)}`);
  }
  if (!row.complete) parts.push(`${row.holesPlayed}/18 หลุม`);
  else if (row.tieBreak) parts.push(`ชนะ Countback ${row.tieBreak}`);
  return parts;
}

function liveDetail(metric: LiveMetric, row: LiveRow) {
  return [
    row.teeName,
    metric === "net_to_par" && row.handicapIndex !== null ? `แต้มต่อ (HC) ${formatHandicap(row.handicapIndex)}` : null,
  ].filter((part): part is string => Boolean(part));
}

/** Marks shared ranks, and tells two players with the same short name apart by their group. */
function finishRows(rows: (Omit<BoardRow, "detail" | "tied"> & { parts: string[] })[], groupOf: (id: string) => number | null): BoardRow[] {
  const perRank = new Map<number, number>();
  const perName = new Map<string, number>();
  for (const row of rows) {
    if (row.rank !== null) perRank.set(row.rank, (perRank.get(row.rank) ?? 0) + 1);
    perName.set(row.name, (perName.get(row.name) ?? 0) + 1);
  }
  return rows.map(({ parts, ...row }) => {
    const group = (perName.get(row.name) ?? 0) > 1 ? groupOf(row.id) : null;
    return {
      ...row,
      detail: [group === null ? null : `ก๊วน ${group}`, ...parts].filter(Boolean).join(" · "),
      tied: row.rank !== null && (perRank.get(row.rank) ?? 0) > 1,
    };
  });
}

type Split = Pick<CompetitionRules, "divisions" | "flightBy">;

function splitLabel(rules: Split, name: string) {
  return rules.flightBy === "division" || !name ? name : `ไฟลท์ ${name}`;
}

/**
 * Divisions are separate competitions (ชาย / หญิง): each comes first and the mixed ranking last.
 * Handicap flights are parts of one competition: the whole field first, as before.
 */
function arrange(rules: Split, flights: { name: string; rows: BoardRow[] }[], all: BoardRow[]): BoardSection[] {
  const parts = flights
    .filter((flight) => flight.rows.length)
    .map((flight) => ({ key: flight.name, label: splitLabel(rules, flight.name), rows: flight.rows, screen: true }));
  const everybody = { key: ALL_KEY, label: "รวม", rows: all, screen: true };
  if (rules.flightBy === "division" && parts.length) {
    return parts.length === 1 ? parts : [...parts, { ...everybody, screen: false }];
  }
  return [everybody, ...parts];
}

export type BoardSource = {
  board: Leaderboard;
  computedAt: string;
  groupOf: (id: string) => number | null;
  holes: HoleAverage[] | null;
  live: { board: LiveBoard | null; hidden: boolean } | null;
  official: boolean;
  playerCount: number;
  prizes: PublicPrize[];
  publishedAt: string | null;
  rules: CompetitionRules;
  verifiedCount: number;
};

export function buildBoardView(source: BoardSource): BoardView {
  const { board, groupOf, live, official, rules } = source;
  const mode: BoardMode = official ? "official" : live ? (live.hidden || !live.board ? "hidden" : "live") : "verified";

  let sections: BoardSection[] = [];
  if (mode === "live" && live?.board) {
    const { metric } = live.board;
    const rows = (list: LiveRow[], inFlight: boolean) =>
      finishRows(
        list.map((row) => ({
          confirmed: row.state === "verified",
          id: row.id,
          name: row.name,
          parts: [...(!inFlight && row.flight && row.flight !== NO_DIVISION ? [splitLabel(rules, row.flight)] : []), ...liveDetail(metric, row)],
          progress: liveProgress(row),
          rank: inFlight ? row.flightRank : row.rank,
          started: row.thru > 0,
          value: row.noReturn ? "–" : formatLiveValue(metric, row.value),
          valueLabel: row.noReturn ? "ไม่มีสกอร์รวม" : liveMetricLabels[metric],
        })),
        groupOf,
      );
    sections = arrange(rules, live.board.flights.map((flight) => ({ name: flight.name, rows: rows(flight.rows, true) })), rows(live.board.overall, false));
  } else if (mode === "official" || mode === "verified") {
    const rows = (list: PlayerResult[], inFlight: boolean) =>
      finishRows(
        list.map((row) => {
          const score = mainScore(rules, row);
          return {
            confirmed: true,
            id: row.id,
            name: row.name,
            parts: [...(!inFlight && row.flight && row.flight !== NO_DIVISION ? [splitLabel(rules, row.flight)] : []), ...resultDetail(rules, row)],
            progress: null,
            rank: inFlight ? row.flightRank : row.rank,
            started: true,
            value: score.value === null ? "–" : String(score.value),
            valueLabel: score.label,
          };
        }),
        groupOf,
      );
    sections = arrange(rules, board.flights.map((flight) => ({ name: flight.name, rows: rows(flight.players, true) })), rows(board.overall, false));
  }

  return {
    computedAt: source.computedAt,
    format: rules.format,
    // Averages give the standings away; with a hidden board they wait as well.
    holes: mode === "hidden" ? null : source.holes,
    mode,
    playerCount: source.playerCount,
    prizes: source.prizes,
    publishedAt: source.publishedAt,
    sections,
    verifiedCount: source.verifiedCount,
  };
}

/** The section of `?flight=`, else the first one. */
export function pickSection(sections: BoardSection[], key: string | null | undefined) {
  return sections.find((section) => section.key === key) ?? sections[0] ?? null;
}

// ---------- moves ----------

/** by > 0 = up. Shown for a minute, long enough to look up from the green and still see it. */
export type RankMove = { at: number; by: number };
export const MOVE_SHOWN_MS = 60_000;

export function rankMoves(before: BoardRow[], after: BoardRow[], shown: Record<string, RankMove>, now: number): Record<string, RankMove> {
  const old = new Map(before.map((row) => [row.id, row.rank]));
  const next: Record<string, RankMove> = {};
  for (const row of after) {
    const was = old.get(row.id) ?? null;
    if (was !== null && row.rank !== null && was !== row.rank) next[row.id] = { at: now, by: was - row.rank };
    else if (shown[row.id] && now - shown[row.id].at < MOVE_SHOWN_MS) next[row.id] = shown[row.id];
  }
  return next;
}

/** Moves per section key and player: the same player can go up in the division and down overall. */
export type BoardMoves = Record<string, Record<string, RankMove>>;

export function boardMoves(before: BoardSection[], after: BoardSection[], shown: BoardMoves, now: number): BoardMoves {
  return Object.fromEntries(
    after.map(({ key, rows }) => [key, rankMoves(before.find((section) => section.key === key)?.rows ?? [], rows, shown[key] ?? {}, now)]),
  );
}

// ---------- clubhouse screen ----------

export type ScreenPage = { key: string; label: string; page: number; pages: number; rows: BoardRow[] };

/** One screenful at a time, section after section. Players who have not started wait until someone has. */
export function screenPages(sections: BoardSection[], perPage: number): ScreenPage[] {
  return sections
    .filter((section) => section.screen)
    .flatMap((section) => {
      const started = section.rows.filter((row) => row.started);
      const rows = started.length ? started : section.rows;
      const pages = Math.max(1, Math.ceil(rows.length / perPage));
      return Array.from({ length: pages }, (_, page) => ({
        key: section.key,
        label: section.label,
        page: page + 1,
        pages,
        rows: rows.slice(page * perPage, (page + 1) * perPage),
      }));
    });
}

/** Bangkok clock with seconds, "10:32:05 น.". Worked out by hand so server and phone write the same. */
export function clockText(iso: string) {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "–";
  return `${new Date(time + 7 * 60 * 60 * 1000).toISOString().slice(11, 19)} น.`;
}
