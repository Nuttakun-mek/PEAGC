// แต้มต่อชมรม (club handicap), computed the WHS way from the club's own verified rounds.
//
// The club is not an authorised association, so this is NOT a "Handicap Index" (WHS Rule 1); it
// is called แต้มต่อชมรม everywhere. A member's official index lives in
// members.official_handicap_index ("Handicap Index ทางการ") and is never overwritten by this.
//
//   score differential = 113 / slope x (adjusted gross - course rating - PCC)  (one decimal)
//   adjusted gross     = each hole capped at net double bogey (par + 2 + strokes received);
//                        without a handicap yet, par + 5. Picked-up holes count as the cap.
//                        14-17 holes played: unplayed holes count as net par.
//   PCC                = playing conditions of the day (-1 .. +3), entered per competition
//   index              = average of the lowest differentials of the latest 20, using the WHS
//                        table below for fewer than 20 rounds (3 rounds minimum), one decimal,
//                        at most 54.0
//   exceptional score  = a differential 7.0+ below the club handicap held that day takes 1.0
//                        (10.0+ below: 2.0) off each of the latest 20 differentials, itself included
//   soft / hard cap    = once 20 rounds exist, an increase of more than 3.0 over the lowest club
//                        handicap of the previous 365 days is halved above 3.0, and the total
//                        increase is at most 5.0
// The club can switch the exceptional score reduction and the caps off and move the cap limits
// (club_handicap_settings); the defaults follow WHS. Only rounds whose tee has a course rating
// and slope count.
//
// Index history (needed for the low index) is not stored: rounds are replayed oldest first, day
// by day, and every day's result is kept in memory. A member has at most a few hundred rounds, so
// the replay is cheap, and a corrected card or a changed setting is reflected at once - stored
// snapshots would have to be rebuilt after every correction.
//
// Pure functions only; loading rounds from the database is in ./club-handicap.ts.

import { HOLES, courseHandicap, strokesReceived } from "./engine";

export const MAX_CLUB_HANDICAP = 54;
export const MIN_ROUNDS_FOR_INDEX = 3;
export const ROUNDS_WINDOW = 20;
/** Caps start once this many rounds exist (WHS: a low index needs 20 scores). */
export const MIN_ROUNDS_FOR_CAPS = 20;
export const LOW_INDEX_DAYS = 365;
export const PCC_MIN = -1;
export const PCC_MAX = 3;

export type HandicapPolicy = {
  /** Lower the latest 20 differentials after an exceptional score. */
  exceptionalScoreReduction: boolean;
  /** Limit increases against the low index of the previous 365 days. */
  caps: boolean;
  /** Increase above this is halved (WHS 3.0). */
  softCap: number;
  /** Increase never exceeds this (WHS 5.0). */
  hardCap: number;
};

export const defaultHandicapPolicy: HandicapPolicy = {
  caps: true,
  exceptionalScoreReduction: true,
  hardCap: 5,
  softCap: 3,
};

/** WHS table: rounds available -> how many lowest differentials count, and the adjustment. */
export function differentialsToUse(count: number): { adjustment: number; use: number } | null {
  if (count < 3) return null;
  if (count === 3) return { adjustment: -2, use: 1 };
  if (count === 4) return { adjustment: -1, use: 1 };
  if (count === 5) return { adjustment: 0, use: 1 };
  if (count === 6) return { adjustment: -1, use: 2 };
  if (count <= 8) return { adjustment: 0, use: 2 };
  if (count <= 11) return { adjustment: 0, use: 3 };
  if (count <= 14) return { adjustment: 0, use: 4 };
  if (count <= 16) return { adjustment: 0, use: 5 };
  if (count <= 18) return { adjustment: 0, use: 6 };
  if (count === 19) return { adjustment: 0, use: 7 };
  return { adjustment: 0, use: 8 };
}

/** Round half away from zero to one decimal, never returning -0. */
export function roundTenth(value: number) {
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * 10 + 1e-9)) / 10;
  return rounded === 0 ? 0 : rounded;
}

/** PCC as stored: an integer -1..3, anything else counts as 0. */
export function normalizePcc(value: unknown) {
  const number = Number(value);
  return Number.isInteger(number) && number >= PCC_MIN && number <= PCC_MAX ? number : 0;
}

export function scoreDifferential(adjustedGross: number, courseRating: number, slopeRating: number, pcc = 0) {
  return roundTenth((113 / slopeRating) * (adjustedGross - courseRating - pcc));
}

/**
 * Exceptional score reduction for one differential against the club handicap held that day:
 * 7.0-9.9 below -> -1, 10.0 or more below -> -2, otherwise 0.
 */
export function exceptionalScoreReduction(indexAtTime: number | null, differential: number) {
  if (indexAtTime === null) return 0;
  const below = roundTenth(indexAtTime - differential);
  if (below >= 10) return -2;
  if (below >= 7) return -1;
  return 0;
}

/**
 * Soft and hard cap: compares the freshly calculated value with the low index. Returns the value
 * to use and which cap changed it.
 */
export function applyCaps(
  calculated: number,
  lowIndex: number | null,
  policy: Pick<HandicapPolicy, "caps" | "hardCap" | "softCap"> = defaultHandicapPolicy,
): { cap: "hard" | "soft" | null; index: number } {
  if (!policy.caps || lowIndex === null) return { cap: null, index: calculated };
  const increase = roundTenth(calculated - lowIndex);
  let index = calculated;
  let cap: "hard" | "soft" | null = null;
  if (increase > policy.softCap) {
    index = roundTenth(lowIndex + policy.softCap + (increase - policy.softCap) / 2);
    cap = "soft";
  }
  if (roundTenth(index - lowIndex) > policy.hardCap) {
    index = roundTenth(lowIndex + policy.hardCap);
    cap = "hard";
  }
  return { cap, index };
}

/** "2026-11-20" shifted by whole days (UTC, no time zone surprises). */
export function shiftDate(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export type IndexRevision = {
  /** Value before the caps. */
  calculated: number;
  cap: "hard" | "soft" | null;
  /** Day of the rounds that produced it; it applies from the next day. */
  date: string;
  /** Club handicap after this day. */
  index: number;
  lowIndex: number | null;
};

/**
 * Lowest club handicap held during the `days` days before `date`: revisions made inside the
 * window plus the one already in effect when the window opened. Null when there is none.
 */
export function lowIndexBefore(history: Pick<IndexRevision, "date" | "index">[], date: string, days = LOW_INDEX_DAYS) {
  const start = shiftDate(date, -days);
  let inEffectAtStart: number | null = null;
  let low: number | null = null;
  for (const revision of history) {
    if (revision.date >= date) continue;
    if (revision.date < start) {
      inEffectAtStart = revision.index; // history is oldest first: the last one wins
    } else {
      low = low === null ? revision.index : Math.min(low, revision.index);
    }
  }
  if (inEffectAtStart !== null) low = low === null ? inEffectAtStart : Math.min(low, inEffectAtStart);
  return low;
}

/**
 * Highest score counted per hole: net double bogey (par + 2 + strokes received for the course
 * handicap) or par + 5 while the player has no handicap yet.
 */
export function holeCaps(pars: number[], strokeIndex: number[], courseHcp: number | null) {
  if (courseHcp === null) return pars.map((par) => par + 5);
  const received = strokesReceived(courseHcp, strokeIndex);
  return pars.map((par, i) => par + 2 + received[i]);
}

/**
 * Adjusted gross score for handicap purposes, or null when fewer than 14 holes were played.
 * `pickups[i]` = hole started but not holed out (counts as the cap).
 */
export function adjustedGrossScore(input: {
  courseHcp: number | null;
  pars: number[];
  pickups?: boolean[];
  strokeIndex: number[];
  strokes: (number | null)[];
}) {
  const caps = holeCaps(input.pars, input.strokeIndex, input.courseHcp);
  const received = input.courseHcp === null ? input.pars.map(() => 0) : strokesReceived(input.courseHcp, input.strokeIndex);
  let played = 0;
  let total = 0;
  for (let i = 0; i < HOLES; i += 1) {
    const value = input.strokes[i];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      played += 1;
      total += Math.min(value, caps[i]);
    } else if (input.pickups?.[i]) {
      played += 1;
      total += caps[i];
    } else {
      total += input.pars[i] + received[i]; // net par for an unplayed hole
    }
  }
  return played >= 14 ? total : null;
}

export type HandicapRound = {
  courseRating: number | null;
  /** "2026-11-20"; rounds are ordered by date, then id. */
  date: string;
  id: string;
  pars: number[];
  /** Playing conditions calculation of that competition (-1 .. +3); missing = 0. */
  pcc?: number | null;
  pickups?: boolean[];
  slopeRating: number | null;
  strokeIndex: number[];
  strokes: (number | null)[];
  /** Tee played, for display only. */
  teeName?: string | null;
};

export type DifferentialRow = {
  /** Sum of exceptional score reductions applied to this differential (0, -1, -2, ...). */
  adjustment: number;
  adjustedGross: number;
  date: string;
  /** Value counted: score differential plus `adjustment`. */
  differential: number;
  /** Reduction this round triggered as an exceptional score (0 / -1 / -2). */
  exceptional: number;
  id: string;
  pcc: number;
  /** Score differential before any reduction. */
  scoreDifferential: number;
  teeName: string | null;
  /** Among the lowest differentials that make up the current value. */
  used: boolean;
};

export type ClubHandicap = {
  /** Value before the caps (null until 3 rated rounds exist). */
  calculated: number | null;
  /** Which cap limited the current value, if any. */
  cap: "hard" | "soft" | null;
  /** Latest rated rounds considered (at most 20), newest first. */
  differentials: DifferentialRow[];
  /** One entry per day with rated rounds, oldest first. */
  history: IndexRevision[];
  /** null until 3 rated rounds exist. */
  index: number | null;
  /** Low index the caps compared against for the current value (null = caps not in play). */
  lowIndex: number | null;
  /** Rated rounds counted in total (all time). */
  rounds: number;
};

/** Index from differentials ordered newest first (only the latest 20 are looked at). */
export function indexFromDifferentials(differentials: number[]) {
  const recent = differentials.slice(0, ROUNDS_WINDOW);
  const table = differentialsToUse(recent.length);
  if (!table) return null;
  const lowest = [...recent].sort((a, b) => a - b).slice(0, table.use);
  const average = lowest.reduce((sum, value) => sum + value, 0) / lowest.length;
  return Math.min(MAX_CLUB_HANDICAP, roundTenth(average + table.adjustment));
}

function isRated(round: HandicapRound) {
  return (
    typeof round.courseRating === "number" &&
    Number.isFinite(round.courseRating) &&
    typeof round.slopeRating === "number" &&
    Number.isFinite(round.slopeRating) &&
    round.slopeRating > 0 &&
    round.pars.length === HOLES &&
    round.strokeIndex.length === HOLES
  );
}

type RecordEntry = Omit<DifferentialRow, "differential" | "used">;

const counted = (entry: RecordEntry) => roundTenth(entry.scoreDifferential + entry.adjustment);

/**
 * Club handicap after the given rounds. Rounds are replayed oldest first, one day at a time, so
 * each round's net double bogey cap and exceptional-score check use the handicap the player held
 * that day (`initialIndex`, e.g. the handicap the club set by hand, until three rated rounds
 * exist; the exceptional-score check only uses a handicap computed from rounds).
 */
export function computeClubHandicap(
  rounds: HandicapRound[],
  options: { initialIndex?: number | null; policy?: HandicapPolicy } = {},
): ClubHandicap {
  const policy = options.policy ?? defaultHandicapPolicy;
  const ordered = rounds
    .filter(isRated)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const record: RecordEntry[] = []; // newest first
  const history: IndexRevision[] = [];
  let current: number | null = null;

  let i = 0;
  while (i < ordered.length) {
    const date = ordered[i].date;
    const heldToday = current;
    const capIndex = current ?? options.initialIndex ?? null;
    let added = false;

    for (; i < ordered.length && ordered[i].date === date; i += 1) {
      const round = ordered[i];
      const par = round.pars.reduce((sum, value) => sum + value, 0);
      const courseHcp = capIndex === null ? null : courseHandicap(capIndex, round.slopeRating!, round.courseRating!, par);
      const adjustedGross = adjustedGrossScore({ courseHcp, pars: round.pars, pickups: round.pickups, strokeIndex: round.strokeIndex, strokes: round.strokes });
      if (adjustedGross === null) continue;
      const pcc = normalizePcc(round.pcc);
      const entry: RecordEntry = {
        adjustedGross,
        adjustment: 0,
        date: round.date,
        exceptional: 0,
        id: round.id,
        pcc,
        scoreDifferential: scoreDifferential(adjustedGross, round.courseRating!, round.slopeRating!, pcc),
        teeName: round.teeName ?? null,
      };
      record.unshift(entry);
      added = true;
      if (policy.exceptionalScoreReduction) {
        const reduction = exceptionalScoreReduction(heldToday, entry.scoreDifferential);
        if (reduction) {
          entry.exceptional = reduction;
          for (const row of record.slice(0, ROUNDS_WINDOW)) row.adjustment += reduction;
        }
      }
    }
    if (!added) continue;

    const calculated = indexFromDifferentials(record.map(counted));
    if (calculated === null) continue;
    const lowIndex = policy.caps && record.length >= MIN_ROUNDS_FOR_CAPS ? lowIndexBefore(history, date) : null;
    const capped = applyCaps(calculated, lowIndex, policy);
    current = Math.min(MAX_CLUB_HANDICAP, capped.index);
    history.push({ calculated, cap: capped.cap, date, index: current, lowIndex });
  }

  const window = record.slice(0, ROUNDS_WINDOW).map((entry) => ({ ...entry, differential: counted(entry) }));
  const table = differentialsToUse(window.length);
  const usedIds = new Set(
    table
      ? [...window].sort((a, b) => a.differential - b.differential || b.date.localeCompare(a.date)).slice(0, table.use).map((row) => row.id)
      : [],
  );
  const latest = history.at(-1) ?? null;

  return {
    calculated: latest?.calculated ?? null,
    cap: latest?.cap ?? null,
    differentials: window.map((row) => ({ ...row, used: usedIds.has(row.id) })),
    history,
    index: current,
    lowIndex: latest?.lowIndex ?? null,
    rounds: record.length,
  };
}

export type HandicapChoice = {
  /** Value to use, or null when the player has none for this method. */
  value: number | null;
  /** Where it came from, for the small grey text next to it. */
  basis: "club" | "club_initial" | "official" | "none";
};

/**
 * The handicap a player brings to a competition. Club handicap falls back to the handicap the club
 * entered by hand (members.handicap) until three rated rounds exist.
 */
export function chooseHandicap(
  source: "club" | "official" | "system36" | "double_peoria" | "none",
  values: { club: number | null; manual: number | null; official: number | null },
): HandicapChoice {
  if (source === "none") return { basis: "none", value: null };
  if (source === "official") {
    return values.official === null ? { basis: "none", value: null } : { basis: "official", value: values.official };
  }
  if (values.club !== null) return { basis: "club", value: values.club };
  if (values.manual !== null) return { basis: "club_initial", value: values.manual };
  return { basis: "none", value: null };
}

/** "14.2" / "+1.5" (plus handicap) / fallback. */
export function formatHandicap(value: number | null | undefined, fallback = "ยังไม่มี") {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback;
  if (value < 0) return `+${Math.abs(value).toFixed(1)}`;
  return value.toFixed(1);
}

/** "+1" / "0" / "-1" for PCC. */
export function formatPcc(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

/** Club settings row -> policy (missing row or columns = WHS defaults). */
export function policyFromSettings(row: {
  caps_enabled?: boolean | null;
  esr_enabled?: boolean | null;
  hard_cap?: number | string | null;
  soft_cap?: number | string | null;
} | null | undefined): HandicapPolicy {
  if (!row) return defaultHandicapPolicy;
  const soft = Number(row.soft_cap);
  const hard = Number(row.hard_cap);
  return {
    caps: row.caps_enabled ?? defaultHandicapPolicy.caps,
    exceptionalScoreReduction: row.esr_enabled ?? defaultHandicapPolicy.exceptionalScoreReduction,
    hardCap: row.hard_cap !== null && row.hard_cap !== undefined && Number.isFinite(hard) ? hard : defaultHandicapPolicy.hardCap,
    softCap: row.soft_cap !== null && row.soft_cap !== undefined && Number.isFinite(soft) ? soft : defaultHandicapPolicy.softCap,
  };
}
