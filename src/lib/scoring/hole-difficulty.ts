// "หลุมที่ยากที่สุดวันนี้": how the field really played each hole, next to the course's printed
// stroke index. Pure; built from whatever cards exist so far, also half-played ones. The live board
// and the score analysis both rank holes here, so no two pages disagree about the hardest one.

import { type CompetitionRules, type PlayerInput, HOLES, rulesForTee } from "./engine";

export type HoleAverage = {
  /** Average strokes over (or under) the par of the tee each player plays. */
  average: number;
  hole: number;
  /** Par on the competition's tee. */
  par: number;
  /** Scores counted; picked-up holes have no number and are left out. */
  players: number;
  /** 1 = the hardest hole today. */
  rank: number;
  /** SI on the competition's tee. */
  strokeIndex: number;
};

/** One or two groups say nothing about the course yet. */
export const MIN_SCORES_PER_HOLE = 5;
const MIN_HOLES = 9;

/** Hardest first; null until enough holes have enough scores. */
export function holeAverages(
  rules: CompetitionRules,
  players: Pick<PlayerInput, "strokes" | "tee">[],
  { minHoles = MIN_HOLES, minScores = MIN_SCORES_PER_HOLE } = {},
): HoleAverage[] | null {
  const sums = Array.from({ length: HOLES }, () => ({ over: 0, players: 0 }));
  for (const player of players) {
    const { pars } = rulesForTee(rules, player.tee);
    for (let i = 0; i < HOLES; i += 1) {
      const strokes = player.strokes[i];
      if (typeof strokes !== "number" || !(strokes > 0)) continue;
      sums[i].over += strokes - pars[i];
      sums[i].players += 1;
    }
  }
  const counted = sums.flatMap((sum, i) =>
    sum.players >= minScores
      ? [{ average: sum.over / sum.players, hole: i + 1, par: rules.pars[i], players: sum.players, strokeIndex: rules.strokeIndex[i] }]
      : [],
  );
  if (counted.length < minHoles) return null;
  // Equally hard today: the course's own order decides, so the list does not jump about.
  counted.sort((a, b) => b.average - a.average || a.strokeIndex - b.strokeIndex);
  return counted.map((row, index) => ({ ...row, average: Math.round(row.average * 100) / 100, rank: index + 1 }));
}

/** "+0.85", "−0.20", "0.00" */
export function formatAverage(value: number) {
  const text = Math.abs(value).toFixed(2);
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text;
}
