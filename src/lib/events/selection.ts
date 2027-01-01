// Choosing people from a competition (e.g. the club team): what the ranking suggests in each
// division, where staff decided otherwise, and what deserves a second look before the list is
// announced. Pure functions; the staff page, the save action and the tests share them.

import { type SelectionResult, type SelectionSlots, selectionLabels, selectionResults } from "../entries/labels";
import { NO_DIVISION } from "../scoring/engine";

/** null = nobody has decided about this person yet. */
export type SelectionChoice = SelectionResult | null;
/** What is chosen now, by registration; a missing key counts as null. */
export type SelectionChoices = Readonly<Record<string, SelectionChoice | undefined>>;

/** What a person's card says. The system only ever suggests people who are "ranked". */
export type CardState =
  /** Confirmed and complete: has a place in the ranking. */
  | "ranked"
  /** Confirmed, but some holes have no score. */
  | "incomplete"
  /** Handed in or typed, staff have not confirmed it. */
  | "waiting"
  | "none"
  /** Marked as not come; staff may still choose them. */
  | "absent";

export const cardStateLabels: Record<CardState, string> = {
  absent: "ไม่มาแสดงตัว",
  incomplete: "การ์ดยืนยันแล้ว แต่ไม่ครบ 18 หลุม",
  none: "ยังไม่มีการ์ด",
  ranked: "ยืนยันการ์ดแล้ว",
  waiting: "การ์ดรอยืนยัน",
};

export type SelectionCandidate = {
  card: CardState;
  division: string | null;
  groupNo: number | null;
  /** Registration id. */
  id: string;
  isMember: boolean;
  name: string;
  /** Place among everybody with a score; equal after countback = the same number (1, 1, 3). */
  overallRank: number | null;
  /** As shown next to the name: "78", "สุทธิ 70". */
  score: string | null;
};

export type RankedCandidate = SelectionCandidate & {
  /** Place within the division. */
  rank: number;
  /** null when the places run out among people with the same rank: that is the committee's call. */
  suggestion: SelectionChoice;
  tiedAtCut: boolean;
};

/** People who stay level after countback where the places run out. */
export type SelectionTie = {
  ids: string[];
  /** Places of each kind left for these people together. */
  main: number;
  rank: number;
  reserve: number;
};

export type SelectionDivision = {
  /** Key in events.selection_slots: the division, "" when the event has none. */
  key: string;
  /** "" = everybody together. */
  name: string;
  ranked: RankedCandidate[];
  slots: { main: number; reserve: number };
  ties: SelectionTie[];
  /** No complete confirmed card: listed apart, never suggested. */
  unranked: SelectionCandidate[];
};

const unrankedOrder: Record<CardState, number> = { absent: 4, incomplete: 1, none: 3, ranked: 0, waiting: 2 };

const hasRank = (person: SelectionCandidate): person is SelectionCandidate & { overallRank: number } => person.overallRank !== null;
const byName = (a: SelectionCandidate, b: SelectionCandidate) => a.name.localeCompare(b.name, "th");

/** How many of the places [from, to) fall on the people at [start, end) of the ranking. */
const placesWithin = (start: number, end: number, from: number, to: number) => Math.max(0, Math.min(end, to) - Math.max(start, from));

/**
 * Ranking of one division with the suggestion for each person: the first `main` = selected, the
 * next `reserve` = reserve, the rest not selected. The overall ranking already applies countback, so
 * the place in the division is "how many of the division are ahead". That also holds when the
 * competition itself is split another way (handicap flights) or not at all.
 */
function rankDivision(people: (SelectionCandidate & { overallRank: number })[], slots: { main: number; reserve: number }) {
  const sorted = [...people].sort((a, b) => a.overallRank - b.overallRank || byName(a, b));
  const cut = slots.main + slots.reserve;
  const ranked: RankedCandidate[] = [];
  const ties: SelectionTie[] = [];
  for (let start = 0; start < sorted.length; ) {
    let end = start + 1;
    while (end < sorted.length && sorted[end].overallRank === sorted[start].overallRank) end += 1;
    const level = sorted.slice(start, end);
    const rank = start + 1;
    const main = placesWithin(start, end, 0, slots.main);
    const reserve = placesWithin(start, end, slots.main, cut);
    const parts = [main, reserve, level.length - main - reserve].filter(Boolean).length;
    const tiedAtCut = cut > 0 && parts > 1;
    if (tiedAtCut) ties.push({ ids: level.map((person) => person.id), main, rank, reserve });
    // Without a number of places there is nothing to suggest.
    const suggestion: SelectionChoice = !cut || tiedAtCut ? null : main ? "selected" : reserve ? "reserve" : "not_selected";
    for (const person of level) ranked.push({ ...person, rank, suggestion, tiedAtCut });
    start = end;
  }
  return { ranked, ties };
}

/** The event's divisions in order (one group when it has none), people without a division last. */
export function buildSelection(candidates: SelectionCandidate[], divisions: string[], slots: SelectionSlots): SelectionDivision[] {
  const keyOf = (person: SelectionCandidate) => {
    if (!divisions.length) return "";
    return person.division && divisions.includes(person.division) ? person.division : NO_DIVISION;
  };
  const keys = divisions.length ? [...divisions] : [""];
  if (divisions.length && candidates.some((person) => keyOf(person) === NO_DIVISION)) keys.push(NO_DIVISION);
  return keys.map((key) => {
    const people = candidates.filter((person) => keyOf(person) === key);
    const places = slots[key] ?? { main: 0, reserve: 0 };
    return {
      key,
      name: key,
      ...rankDivision(people.filter(hasRank), places),
      slots: places,
      unranked: people.filter((person) => !hasRank(person)).sort((a, b) => unrankedOrder[a.card] - unrankedOrder[b.card] || byName(a, b)),
    };
  });
}

/** Everybody of a division, in the order they are listed and numbered. */
export function divisionPeople(division: SelectionDivision): SelectionCandidate[] {
  return [...division.ranked, ...division.unranked];
}

/** "อันดับ 5 เท่ากัน 3 คน แต่เหลือตัวจริง 1 ที่ และตัวสำรอง 1 ที่" */
export function tieText(tie: SelectionTie) {
  const places = [tie.main ? `ตัวจริง ${tie.main} ที่` : "", tie.reserve ? `ตัวสำรอง ${tie.reserve} ที่` : ""].filter(Boolean);
  return `อันดับ ${tie.rank} เท่ากัน ${tie.ids.length} คน แต่เหลือ${places.join(" และ")}`;
}

/** The choices the ranking makes by itself: nothing for a tie at the cut or for people without a rank. */
export function suggestedChoices(divisions: SelectionDivision[]): Record<string, SelectionChoice> {
  return Object.fromEntries(divisions.flatMap((division) => division.ranked.map((person) => [person.id, person.suggestion])));
}

/** What the form opens with: the suggestion until something has been saved, then what was saved. */
export function startingChoices(divisions: SelectionDivision[], saved: Readonly<Record<string, { result: SelectionResult }>>): Record<string, SelectionChoice> {
  if (!Object.keys(saved).length) return suggestedChoices(divisions);
  return Object.fromEntries(divisions.flatMap((division) => divisionPeople(division).map((person) => [person.id, saved[person.id]?.result ?? null])));
}

/** Staff decided something else than the ranking says. False while there is nothing to compare. */
export function differsFromSuggestion(suggestion: SelectionChoice, choice: SelectionChoice) {
  return suggestion !== null && choice !== null && suggestion !== choice;
}

export type ChoiceCounts = Record<SelectionResult | "undecided", number>;

export function countChoices(division: SelectionDivision, choices: SelectionChoices): ChoiceCounts {
  const counts: ChoiceCounts = { not_selected: 0, reserve: 0, selected: 0, undecided: 0 };
  for (const person of divisionPeople(division)) counts[choices[person.id] ?? "undecided"] += 1;
  return counts;
}

export function isSelectionResult(value: unknown): value is SelectionResult {
  return selectionResults.includes(value as SelectionResult);
}

export type SavedSelection = { note: string | null; position: number | null; result: SelectionResult };
export type SelectionChange = { note: string | null; result: SelectionChoice };
/** One row of save_event_selections(); a null result clears that person. */
export type SelectionRow = { note: string | null; position: number | null; registration_id: string; result: SelectionChoice };

/**
 * What was decided on a form that may have been open for a while. A line left as it was opened
 * counts only for the first save, when the suggestion becomes the choice: later it would undo what a
 * colleague saved in the meantime.
 */
export function selectionChanges(
  posted: ReadonlyMap<string, SelectionChange>,
  opened: Readonly<Record<string, SelectionChange | undefined>>,
  saved: ReadonlyMap<string, SavedSelection>,
): Map<string, SelectionChange> {
  return new Map(
    [...posted].filter(([id, choice]) => {
      const before = opened[id];
      const untouched = before?.result === choice.result && before.note === choice.note;
      return !untouched || !saved.size;
    }),
  );
}

/**
 * The rows to write: only people whose result, note or number in the list differs from what is
 * stored, so two committee members can work side by side and the audit line says what changed.
 * ตัวจริง and ตัวสำรอง are numbered in rank order, people without a rank after them ("ตัวสำรอง ลำดับที่ 2" is
 * what a reserve reads). Somebody who is no longer in the event loses their row.
 */
export function selectionRows(
  divisions: SelectionDivision[],
  saved: ReadonlyMap<string, SavedSelection>,
  changes: ReadonlyMap<string, SelectionChange> = new Map(),
): SelectionRow[] {
  const rows: SelectionRow[] = [];
  const present = new Set<string>();
  for (const division of divisions) {
    const numbered = { reserve: 0, selected: 0 };
    for (const person of divisionPeople(division)) {
      present.add(person.id);
      const before = saved.get(person.id);
      const change = changes.get(person.id);
      const result = change ? change.result : (before?.result ?? null);
      const note = result ? ((change ? change.note : before?.note) ?? null) : null;
      let position: number | null = null;
      if (result === "selected" || result === "reserve") {
        numbered[result] += 1;
        position = numbered[result];
      }
      const same = result === (before?.result ?? null) && note === (before?.note ?? null) && position === (before?.position ?? null);
      if (!same) rows.push({ note, position, registration_id: person.id, result });
    }
  }
  for (const id of saved.keys()) {
    if (!present.has(id)) rows.push({ note: null, position: null, registration_id: id, result: null });
  }
  return rows;
}

/** Is the announced leaderboard the one the confirmed cards give now? */
export type ResultsState = "published" | "unpublished" | "outdated";

const resultsTexts: Record<ResultsState, string> = {
  outdated: "ผลคะแนนที่ประกาศไว้ไม่ตรงกับการ์ดล่าสุด ประกาศผลใหม่ในหน้าสกอร์ก่อน",
  published: "ประกาศผลคะแนนแล้ว",
  unpublished: "ยังไม่ประกาศผลคะแนน ผู้สมัครจะเห็นผลคัดเลือกก่อนเห็นอันดับของตัวเอง",
};

/** One line of the list to look through before announcing. It informs; nothing here blocks. */
export type SelectionCheck = { key: "cards" | "decided" | "members" | "places" | "results"; ok: boolean; text: string };

const listNames = (names: string[], most = 4) => (names.length > most ? `${names.slice(0, most).join(", ")} และอีก ${names.length - most} คน` : names.join(", "));

export function selectionChecks({
  choices,
  divisions,
  requireClubMember,
  results,
}: {
  choices: SelectionChoices;
  divisions: SelectionDivision[];
  /** events.require_club_member: whoever is chosen must join the club. */
  requireClubMember: boolean;
  results: ResultsState;
}): SelectionCheck[] {
  const everybody = divisions.flatMap(divisionPeople);
  const checks: SelectionCheck[] = [];

  const players = everybody.filter((person) => person.card !== "absent");
  const open = players.filter((person) => person.card === "none" || person.card === "waiting").length;
  checks.push({
    key: "cards",
    ok: !open,
    text: open ? `ยังไม่ยืนยันการ์ด ${open} จาก ${players.length} คน อันดับอาจเปลี่ยนเมื่อยืนยันครบ` : `ยืนยันการ์ดครบ ${players.length} คน`,
  });
  checks.push({ key: "results", ok: results === "published", text: resultsTexts[results] });

  const gaps = divisions.flatMap((division) => {
    const counts = countChoices(division, choices);
    return ([["selected", division.slots.main], ["reserve", division.slots.reserve]] as const).flatMap(([result, places]) => {
      const gap = counts[result] - places;
      if (!gap) return [];
      return `${division.name ? `${division.name} ` : ""}${selectionLabels[result]}${gap < 0 ? "ขาด" : "เกิน"} ${Math.abs(gap)} คน`;
    });
  });
  checks.push({ key: "places", ok: !gaps.length, text: gaps.length ? gaps.join(" · ") : "จำนวนครบตามที่ตั้งไว้" });

  const undecided = everybody.filter((person) => !choices[person.id]).length;
  checks.push({
    key: "decided",
    ok: !undecided,
    text: undecided ? `ยังไม่ตัดสิน ${undecided} คน คนกลุ่มนี้จะยังไม่เห็นผลของตัวเอง` : "ตัดสินครบทุกคนแล้ว",
  });

  if (requireClubMember) {
    const outside = everybody.filter((person) => !person.isMember && (choices[person.id] === "selected" || choices[person.id] === "reserve"));
    checks.push({
      key: "members",
      ok: !outside.length,
      text: outside.length
        ? `ยังไม่เป็นสมาชิกชมรม ${outside.length} คน: ${listNames(outside.map((person) => person.name))}`
        : "คนที่เลือกเป็นสมาชิกชมรมครบแล้ว",
    });
  }
  return checks;
}
