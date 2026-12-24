// Live standings while a round is being played. Pure; the public leaderboard and the group
// scoring page call it with whatever each player has so far (a verified card, a handed-in card or
// the group's working card).
//
// A half-played card cannot be ranked by its total, so the live board ranks on a figure that
// means the same after any number of holes:
//   stableford                      points so far (higher is better; a pickup scores 0)
//   stroke_net (handicap, not Peoria) net strokes against par so far, on the player's own tee
//   stroke_gross, System 36, Peoria  strokes against par so far (the card handicap only exists
//                                    once all 18 holes are in)
// In stroke play a picked-up hole means no return: the player drops below everyone with a score.
// The official result is still the engine's computeLeaderboard on verified cards.

import {
  type CompetitionRules,
  HOLES,
  type PlayerInput,
  flightFor,
  playingHandicapFor,
  rulesForTee,
  scorePlayer,
  strokesReceived,
  usesDoublePeoria,
} from "@/lib/scoring/engine";

export type LiveState = "verified" | "submitted" | "playing" | "not_started";

export type LiveInput = PlayerInput & { state: LiveState };

export type LiveMetric = "points" | "net_to_par" | "to_par";

export type LiveRow = {
  flight: string;
  flightRank: number | null;
  handicapIndex: number | null;
  id: string;
  name: string;
  /** A picked-up hole in stroke play: no total, listed after the players with a score. */
  noReturn: boolean;
  rank: number | null;
  state: LiveState;
  teeName: string | null;
  /** Holes with strokes or a pickup. */
  thru: number;
  /** The ranked figure (see LiveMetric); null before the first hole. */
  value: number | null;
};

export type LiveBoard = {
  flights: { name: string; rows: LiveRow[] }[];
  metric: LiveMetric;
  overall: LiveRow[];
};

export const liveMetricLabels: Record<LiveMetric, string> = {
  net_to_par: "สุทธิเทียบพาร์",
  points: "สเตเบิลฟอร์ด",
  to_par: "เทียบพาร์",
};

export const liveStateLabels: Record<LiveState, string> = {
  not_started: "ยังไม่เริ่ม",
  playing: "กำลังเล่น",
  submitted: "ส่งการ์ดแล้ว รอยืนยัน",
  verified: "ยืนยันแล้ว",
};

export function liveMetric(rules: Pick<CompetitionRules, "format" | "handicapSource">): LiveMetric {
  if (rules.format === "stableford") return "points";
  if (rules.format === "stroke_net" && rules.handicapSource !== "none" && !usesDoublePeoria(rules)) return "net_to_par";
  return "to_par";
}

/** "E", "+3", "−2" (a real minus sign, so the column lines up). */
export function formatToPar(value: number) {
  if (value === 0) return "E";
  return value > 0 ? `+${value}` : `−${Math.abs(value)}`;
}

export function formatLiveValue(metric: LiveMetric, value: number | null) {
  if (value === null) return "–";
  return metric === "points" ? String(value) : formatToPar(value);
}

/** Hole indexes (0-17) in playing order for a group starting on `startHole` (1-18). */
export function holeOrder(startHole: number | null | undefined) {
  const start = startHole && startHole >= 1 && startHole <= HOLES ? startHole - 1 : 0;
  return Array.from({ length: HOLES }, (_, i) => (start + i) % HOLES);
}

/** What one player has so far. */
export function liveStanding(rules: CompetitionRules, player: PlayerInput) {
  const metric = liveMetric(rules);
  const own = rulesForTee(rules, player.tee);
  const strokes = Array.from({ length: HOLES }, (_, i) => {
    const value = player.strokes[i];
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  });
  const pickups = Array.from({ length: HOLES }, (_, i) => strokes[i] === null && Boolean(player.pickups?.[i]));
  const thru = strokes.filter((value, i) => value !== null || pickups[i]).length;

  if (metric === "points") {
    const scored = scorePlayer(rules, { ...player, strokes, pickups });
    return { noReturn: false, thru, value: thru ? scored.points : null };
  }

  const noReturn = pickups.some(Boolean);
  const played = strokes.flatMap((value, i) => (value === null ? [] : [i]));
  if (!played.length || noReturn) return { noReturn, thru, value: null };
  const received = metric === "net_to_par" ? strokesReceived(playingHandicapFor(own, player.handicapIndex), own.strokeIndex) : null;
  const value = played.reduce((sum, i) => sum + (strokes[i] ?? 0) - own.pars[i] - (received ? received[i] : 0), 0);
  return { noReturn, thru, value };
}

function rankRows(metric: LiveMetric, rows: Omit<LiveRow, "flightRank" | "rank">[]) {
  const scored = rows.filter((row) => row.value !== null && !row.noReturn);
  const direction = metric === "points" ? -1 : 1;
  scored.sort((a, b) => direction * ((a.value ?? 0) - (b.value ?? 0)) || b.thru - a.thru || a.name.localeCompare(b.name, "th"));
  const noReturn = rows.filter((row) => row.noReturn).sort((a, b) => b.thru - a.thru || a.name.localeCompare(b.name, "th"));
  const waiting = rows
    .filter((row) => row.value === null && !row.noReturn)
    .sort((a, b) => a.name.localeCompare(b.name, "th"));

  const ranks = new Map<string, number>();
  scored.forEach((row, index) => {
    const previous = scored[index - 1];
    ranks.set(row.id, previous && previous.value === row.value ? ranks.get(previous.id)! : index + 1);
  });
  return { order: [...scored, ...noReturn, ...waiting], ranks };
}

export function computeLiveBoard(rules: CompetitionRules, players: LiveInput[]): LiveBoard {
  const metric = liveMetric(rules);
  const base = players.map((player) => {
    const standing = liveStanding(rules, player);
    return {
      flight: flightFor(rules, player.handicapIndex),
      handicapIndex: player.handicapIndex,
      id: player.id,
      name: player.name,
      noReturn: standing.noReturn,
      state: player.state,
      teeName: player.tee && player.tee.id !== rules.courseTeeId ? player.tee.name : null,
      thru: standing.thru,
      value: standing.value,
    };
  });

  const overall = rankRows(metric, base);
  const flightRanks = new Map<string, number>();
  const flightNames = [...rules.flights.map((flight) => flight.name), "ไม่มีแต้มต่อ", "นอกไฟลท์"];
  const flights = rules.flights.length
    ? flightNames
        .map((name) => {
          const ranked = rankRows(metric, base.filter((row) => row.flight === name));
          ranked.ranks.forEach((rank, id) => flightRanks.set(id, rank));
          return { name, order: ranked.order };
        })
        .filter((flight) => flight.order.length)
    : [];

  const finish = (row: (typeof base)[number]): LiveRow => ({
    ...row,
    flightRank: flightRanks.get(row.id) ?? null,
    rank: overall.ranks.get(row.id) ?? null,
  });
  return {
    flights: flights.map((flight) => ({ name: flight.name, rows: flight.order.map(finish) })),
    metric,
    overall: overall.order.map(finish),
  };
}

/** "หลุม 12", "ครบ 18 หลุม", by state: the short progress line on the live board. */
export function liveProgress(row: Pick<LiveRow, "noReturn" | "state" | "thru">) {
  if (row.state === "verified") return liveStateLabels.verified;
  if (row.state === "submitted") return liveStateLabels.submitted;
  if (!row.thru) return liveStateLabels.not_started;
  const holes = row.thru === HOLES ? "ครบ 18 หลุม" : `เล่นแล้ว ${row.thru} หลุม`;
  return row.noReturn ? `${holes} · เก็บลูก` : holes;
}
