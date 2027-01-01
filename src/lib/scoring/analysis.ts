// What the confirmed cards of a competition say: how hard every hole played next to what the course
// prints (SI), and where each player gained and lost strokes. Pure; the pages give it the same cards
// the ranking is worked out from.
//
//   picked-up hole  has no number: in no average, total or gain. It counts as double bogey or worse,
//                   and a player's weak spots name it.
//   empty hole      counts nowhere.
//   own tee         strokes are measured against the pars of the tee the player played.
//   a single card   nobody to compare with: no gains, no best or worst holes.
//
// How hard a hole is (its average and rank) comes from ./hole-difficulty, as on the live board, so no
// two pages disagree about the hardest hole. The order of the players is always the engine's.

import { type CompetitionRules, HOLES, NO_DIVISION, type PlayerInput, computeLeaderboard, rulesForTee } from "./engine";
import { formatAverage, holeAverages } from "./hole-difficulty";

/** A confirmed card: the part of the ranking's own input that matters here. */
export type AnalysisCard = Pick<PlayerInput, "division" | "id" | "pickups" | "strokes" | "tee">;

/** A score against par in golfers' words. */
export type Outcome = "birdie" | "par" | "bogey" | "double";

export const outcomes: Outcome[] = ["birdie", "par", "bogey", "double"];

export const outcomeLabels: Record<Outcome, string> = {
  birdie: "เบอร์ดี้หรือดีกว่า",
  bogey: "โบกี้",
  double: "ดับเบิลโบกี้ขึ้นไป",
  par: "พาร์",
};

export type OutcomeCounts = Record<Outcome, number>;

type CardHole = {
  hole: number;
  /** Strokes over par; null when picked up or empty. */
  over: number | null;
  par: number;
  pickedUp: boolean;
  strokeIndex: number;
  strokes: number | null;
};

/** The 18 holes of a card as this player played them: pars and SI of their own tee. */
function readCard(rules: CompetitionRules, card: Pick<AnalysisCard, "pickups" | "strokes" | "tee">): CardHole[] {
  const own = rulesForTee(rules, card.tee);
  return Array.from({ length: HOLES }, (_, i) => {
    const value = card.strokes[i];
    const strokes = typeof value === "number" && value > 0 ? value : null;
    return {
      hole: i + 1,
      over: strokes === null ? null : strokes - own.pars[i],
      par: own.pars[i],
      pickedUp: strokes === null && Boolean(card.pickups?.[i]),
      strokeIndex: own.strokeIndex[i],
      strokes,
    };
  });
}

function countOutcomes(holes: CardHole[]): OutcomeCounts {
  const counts: OutcomeCounts = { birdie: 0, bogey: 0, double: 0, par: 0 };
  for (const { over, pickedUp } of holes) {
    if (pickedUp) counts.double += 1;
    else if (over !== null) counts[over < 0 ? "birdie" : over === 0 ? "par" : over === 1 ? "bogey" : "double"] += 1;
  }
  return counts;
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const twoDecimals = (value: number) => Math.round(value * 100) / 100;

/** "4", "4 และ 12", "4, 12 และ 9" */
export const holeList = (holes: number[]) =>
  holes.length > 1 ? `${holes.slice(0, -1).join(", ")} และ ${holes[holes.length - 1]}` : holes.join("");

/** Strokes over par per hole, "+0.85"; "–" when there is nothing to work it out from. */
export const formatPerHole = (value: number | null) => (value === null ? "–" : formatAverage(twoDecimals(value)));

/** The division a card counts in, as in the ranking; "" when the event has none. */
export function divisionOf(card: Pick<AnalysisCard, "division">, divisions: string[]) {
  if (!divisions.length) return "";
  return card.division && divisions.includes(card.division) ? card.division : NO_DIVISION;
}

// ---------- holes ----------

export type HoleAnalysis = {
  /** Average strokes over par; null when nobody finished the hole. */
  average: number | null;
  /** Cards that count here: a score or a pickup. */
  cards: number;
  /** Clearly harder or easier than the course prints; null = about as printed, or too few scores to say. */
  differs: "easier" | "harder" | null;
  hole: number;
  outcomes: OutcomeCounts;
  par: number;
  /** 1 = the hardest hole; null while it has too few scores to be ranked. */
  rank: number | null;
  /** Cards with a number here: what the average is worked out from. */
  scores: number;
  strokeIndex: number;
};

/** This many places away from its printed SI, and a hole is worth a word. */
export const SI_GAP = 6;

/** Whose par and SI to print beside the cards: the tee they were all played from (a ladies' division), else the competition's. */
export function printedRules(rules: CompetitionRules, cards: AnalysisCard[]) {
  const tee = cards[0]?.tee;
  return tee && cards.every((card) => card.tee?.id === tee.id) ? rulesForTee(rules, tee) : rules;
}

/** All 18 holes in the order of the course. */
export function analyseHoles(rules: CompetitionRules, cards: AnalysisCard[]): HoleAnalysis[] {
  const { pars, strokeIndex } = printedRules(rules, cards);
  const played = cards.map((card) => readCard(rules, card));
  // A place needs enough scores, as on the live board. An average does not: a small division still compares its players.
  const ranks = new Map((holeAverages(rules, cards) ?? []).map((row) => [row.hole, row.rank]));
  const averages = new Map((holeAverages(rules, cards, { minHoles: 1, minScores: 1 }) ?? []).map((row) => [row.hole, row]));
  return Array.from({ length: HOLES }, (_, i) => {
    const here = played.map((holes) => holes[i]);
    const scored = averages.get(i + 1);
    const rank = ranks.get(i + 1) ?? null;
    // A place among 18 can only be held against the printed one when all 18 have a place.
    const gap = rank !== null && ranks.size === HOLES ? strokeIndex[i] - rank : 0;
    return {
      average: scored?.average ?? null,
      cards: here.filter((hole) => hole.pickedUp || hole.over !== null).length,
      differs: gap >= SI_GAP ? "harder" : gap <= -SI_GAP ? "easier" : null,
      hole: i + 1,
      outcomes: countOutcomes(here),
      par: pars[i],
      rank,
      scores: scored?.players ?? 0,
      strokeIndex: strokeIndex[i],
    };
  });
}

/** The holes that have a place, hardest first. */
export function hardestFirst(holes: HoleAnalysis[]) {
  return holes
    .filter((hole): hole is HoleAnalysis & { average: number; rank: number } => hole.average !== null && hole.rank !== null)
    .sort((a, b) => a.rank - b.rank);
}

/** The one sentence that says what stands out: "หลุม 12 ยากกว่าที่สนามกำหนด ...". */
export function holesFinding(holes: HoleAnalysis[]) {
  const ranked = hardestFirst(holes);
  if (!ranked.length) return "สกอร์ยังน้อย ยังบอกไม่ได้ว่าหลุมไหนยาก";
  for (const [key, words] of [["harder", "ยากกว่าที่สนามกำหนด"], ["easier", "ง่ายกว่าที่สนามกำหนด"]] as const) {
    const found = ranked.filter((hole) => hole.differs === key).sort((a, b) => Math.abs(b.strokeIndex - b.rank) - Math.abs(a.strokeIndex - a.rank));
    if (!found.length) continue;
    const [clearest] = found;
    const which = found.length > 1 ? `หลุม ${clearest.hole} ` : "";
    return `หลุม ${holeList(found.map((hole) => hole.hole))} ${words} ${which}เป็น SI ${clearest.strokeIndex} แต่ยากเป็นอันดับ ${clearest.rank}`;
  }
  const hardest = `ยากที่สุดคือหลุม ${ranked[0].hole} เฉลี่ย ${formatAverage(ranked[0].average)}`;
  return `${ranked.length === HOLES ? "ความยากใกล้เคียงกับที่สนามกำหนด" : "ในหลุมที่มีสกอร์พอ"} ${hardest}`;
}

// ---------- rounds ----------

export const parTypes = [3, 4, 5] as const;

/** One round in figures. For an average round every figure is a mean. */
export type RoundFigures = {
  /** Holes 10-18; this and `front` are null while one of the nine has no number. */
  back: number | null;
  /** Average strokes over par on the par 3s, 4s and 5s. */
  byPar: Record<(typeof parTypes)[number], number | null>;
  front: number | null;
  outcomes: OutcomeCounts;
  toPar: number | null;
  /** Null without a number on all 18 holes, like the ranking's gross score. */
  total: number | null;
};

const strokesOf = (holes: CardHole[]) =>
  holes.reduce<number | null>((sum, hole) => (sum === null || hole.strokes === null ? null : sum + hole.strokes), 0);

function figuresOf(holes: CardHole[]): RoundFigures {
  const total = strokesOf(holes);
  const onPar = (par: number) => mean(holes.flatMap((hole) => (hole.par === par && hole.over !== null ? [hole.over] : [])));
  return {
    back: strokesOf(holes.slice(9)),
    byPar: { 3: onPar(3), 4: onPar(4), 5: onPar(5) },
    front: strokesOf(holes.slice(0, 9)),
    outcomes: countOutcomes(holes),
    toPar: total === null ? null : total - holes.reduce((sum, hole) => sum + hole.par, 0),
    total,
  };
}

function averageOf(rounds: RoundFigures[]): RoundFigures {
  const of = (pick: (round: RoundFigures) => number | null) =>
    mean(rounds.flatMap((round) => {
      const value = pick(round);
      return value === null ? [] : [value];
    }));
  const count = (key: Outcome) => of((round) => round.outcomes[key]) ?? 0;
  return {
    back: of((round) => round.back),
    byPar: { 3: of((round) => round.byPar[3]), 4: of((round) => round.byPar[4]), 5: of((round) => round.byPar[5]) },
    front: of((round) => round.front),
    outcomes: { birdie: count("birdie"), bogey: count("bogey"), double: count("double"), par: count("par") },
    toPar: of((round) => round.toPar),
    total: of((round) => round.total),
  };
}

/** The average player of these cards; null when there is no second card to compare with. */
export function averageRound(rules: CompetitionRules, cards: AnalysisCard[]) {
  return cards.length > 1 ? averageOf(cards.map((card) => figuresOf(readCard(rules, card)))) : null;
}

export type RoundHole = CardHole & {
  /** The average over par of the cards it is compared with; null when nobody else has a number here. */
  average: number | null;
  /** That average minus the player's own: above 0 = better than the others. */
  gain: number | null;
};

export type PlayerRound = RoundFigures & {
  /** Up to three holes that gained the most, best first. */
  best: RoundHole[];
  holes: RoundHole[];
  /** Up to three that lost the most, worst first. */
  worst: RoundHole[];
};

/** Less than a quarter of a stroke from the average is not worth a word. */
const NOTABLE = 0.25;

/** One round hole by hole; `field` = analyseHoles of the cards it is compared with, this one among them. */
export function analyseRound(rules: CompetitionRules, card: AnalysisCard, field: HoleAnalysis[]): PlayerRound {
  const played = readCard(rules, card);
  const holes = played.map((hole, i): RoundHole => {
    const average = field[i].scores > 1 ? field[i].average : null;
    return { ...hole, average, gain: average === null || hole.over === null ? null : twoDecimals(average - hole.over) };
  });
  const compared = holes.filter((hole): hole is RoundHole & { gain: number } => hole.gain !== null);
  // Equal gains: among the best the harder hole first, among the worst the easier one.
  return {
    ...figuresOf(played),
    best: compared.filter((hole) => hole.gain >= NOTABLE).sort((a, b) => b.gain - a.gain || a.strokeIndex - b.strokeIndex).slice(0, 3),
    holes,
    worst: compared.filter((hole) => hole.gain <= -NOTABLE).sort((a, b) => a.gain - b.gain || b.strokeIndex - a.strokeIndex).slice(0, 3),
  };
}

/** Strong and weak spots in plain words; `average` = averageRound of the same cards. */
export function roundNotes(round: PlayerRound, average: RoundFigures | null) {
  const strong: string[] = [];
  const weak: string[] = [];

  const pickups = round.holes.filter((hole) => hole.pickedUp).map((hole) => hole.hole);
  if (pickups.length) weak.push(`เก็บลูกที่หลุม ${holeList(pickups)}`);

  // The kinds of hole this player is best at first: against the others, or by themselves without any.
  const kinds = parTypes
    .flatMap((par) => {
      const own = round.byPar[par];
      return own === null ? [] : [{ gain: (average?.byPar[par] ?? own) - own, own, par }];
    })
    .sort((a, b) => b.gain - a.gain || a.own - b.own);
  for (const { gain, par } of kinds) {
    if (gain >= NOTABLE) strong.push(`หลุมพาร์ ${par} ดีกว่าค่าเฉลี่ย ${gain.toFixed(1)} สโตรกต่อหลุม`);
  }
  for (const { gain, par } of [...kinds].reverse()) {
    if (gain <= -NOTABLE) weak.push(`หลุมพาร์ ${par} เสียมากกว่าค่าเฉลี่ย ${(-gain).toFixed(1)} สโตรกต่อหลุม`);
  }
  if (round.best.length) strong.push(`ดีกว่าคนอื่นมากที่สุดที่หลุม ${holeList(round.best.map((hole) => hole.hole))}`);
  if (round.worst.length) weak.push(`เสียให้คนอื่นมากที่สุดที่หลุม ${holeList(round.worst.map((hole) => hole.hole))}`);

  // Nothing better than the others, or nobody to compare with: what the card says by itself.
  const good = round.outcomes.birdie + round.outcomes.par;
  if (!strong.length && good) strong.push(`ทำพาร์หรือดีกว่าได้ ${good} หลุม`);
  else if (!strong.length && kinds.length) strong.push(`หลุมพาร์ ${kinds[0].par} เสียน้อยที่สุด เฉลี่ย ${formatPerHole(kinds[0].own)} ต่อหลุม`);
  const last = kinds[kinds.length - 1];
  if (!average && last && last.own - kinds[0].own >= NOTABLE) weak.push(`หลุมพาร์ ${last.par} เสียมากที่สุด เฉลี่ย ${formatPerHole(last.own)} ต่อหลุม`);
  return { strong, weak };
}

/** Hole by hole against par: how often `a` was better than, level with or worse than `b`. */
export function compareRounds(a: PlayerRound, b: PlayerRound) {
  const result = { better: 0, level: 0, worse: 0 };
  a.holes.forEach(({ over }, i) => {
    const other = b.holes[i].over;
    if (over !== null && other !== null) result[over < other ? "better" : over > other ? "worse" : "level"] += 1;
  });
  return result;
}

// ---------- the players' table ----------

/** One line of the table: plain values, so the browser sorts them without asking again. */
export type PlayerRow = {
  back: number | null;
  birdie: number;
  division: string;
  front: number | null;
  id: string;
  name: string;
  par3: number | null;
  par4: number | null;
  par5: number | null;
  /** The official place: within the division where the ranking is split by division, else overall. */
  rank: number | null;
  /** The player's own tee when it is not the competition's. */
  teeName: string | null;
  total: number | null;
};

/** Everybody with a confirmed card, in the official order. */
export function playerRows(rules: CompetitionRules, divisions: string[], players: PlayerInput[]): PlayerRow[] {
  const byDivision = rules.flightBy === "division" && rules.divisions.length > 0;
  const cards = new Map(players.map((player) => [player.id, player]));
  return computeLeaderboard(rules, players).overall.map((result) => {
    const card = cards.get(result.id)!;
    const { back, byPar, front, outcomes: counts, total } = figuresOf(readCard(rules, card));
    return {
      back,
      birdie: counts.birdie,
      division: divisionOf(card, divisions),
      front,
      id: result.id,
      name: result.name,
      par3: byPar[3],
      par4: byPar[4],
      par5: byPar[5],
      rank: byDivision ? result.flightRank : result.rank,
      teeName: result.teeName ?? null,
      total,
    };
  });
}

export type PlayerColumn = Exclude<keyof PlayerRow, "division" | "id" | "teeName">;

/** Empty values stay last either way; equal ones keep the order they came in. */
export function sortPlayers(rows: PlayerRow[], column: PlayerColumn, descending: boolean) {
  const direction = descending ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a[column];
    const y = b[column];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return direction * (typeof x === "string" ? x.localeCompare(String(y), "th") : x - Number(y));
  });
}

// ---------- all rounds of a member ----------

export type MemberRound = {
  card: Pick<AnalysisCard, "pickups" | "strokes" | "tee">;
  date: string;
  /** The event. */
  name: string;
  rules: CompetitionRules;
};

/** `toPar` and `total` are null for a card with a picked-up or empty hole. */
export type RoundResult = { date: string; name: string; toPar: number | null; total: number | null };

export type ScoringProfile = {
  average: RoundFigures;
  /** Lowest against par; the latest one when two are equal. */
  best: (RoundResult & { toPar: number }) | null;
  /** Newest first. */
  rounds: RoundResult[];
};

export function scoringProfile(played: MemberRound[]): ScoringProfile | null {
  if (!played.length) return null;
  const figures = played.map(({ card, rules }) => figuresOf(readCard(rules, card)));
  const rounds = played
    .map(({ date, name }, i): RoundResult => ({ date, name, toPar: figures[i].toPar, total: figures[i].total }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const complete = rounds.filter((round): round is RoundResult & { toPar: number } => round.toPar !== null);
  return {
    average: averageOf(figures),
    best: complete.reduce<ScoringProfile["best"]>((best, round) => (best && best.toPar <= round.toPar ? best : round), null),
    rounds,
  };
}

/** The mean of whole rounds against par: "+16.3", "−0.4". */
export function formatMeanToPar(value: number) {
  const text = Math.abs(value).toFixed(1);
  return text === "0.0" ? text : `${value > 0 ? "+" : "−"}${text}`;
}
