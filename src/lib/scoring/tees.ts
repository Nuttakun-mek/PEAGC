// Per-player tees: a competition is played from the event's default tee, and staff can put single
// players on another tee of the same course (e.g. ladies on the red tee). Pure helpers shared by
// the scoring data loader, the event page and the tee sheet.

import { type CompetitionRules, type PlayerTee, defaultRules, playingHandicapFor, rulesForTee } from "./engine";

/** golf_course_tees row as embedded from event_registrations.course_tee_id. */
export type CourseTeeRow = {
  color?: string | null;
  course_id: string;
  course_rating: number | string | null;
  id: string;
  name: string;
  par: number[];
  slope_rating: number | null;
  stroke_index: number[];
};

export function toPlayerTee(row: CourseTeeRow): PlayerTee {
  return {
    courseRating: row.course_rating === null || row.course_rating === undefined ? null : Number(row.course_rating),
    id: row.id,
    name: row.name,
    pars: row.par.map(Number),
    slopeRating: row.slope_rating === null || row.slope_rating === undefined ? null : Number(row.slope_rating),
    strokeIndex: row.stroke_index.map(Number),
  };
}

/**
 * The player's own tee when it applies: set, not the competition's tee, and on the competition's
 * course (rules saved before courseId existed use the event's course). Otherwise null = default.
 */
export function playerTeeFor(
  rules: Pick<CompetitionRules, "courseId" | "courseTeeId"> | null,
  row: CourseTeeRow | null | undefined,
  eventCourseId: string | null | undefined,
): PlayerTee | null {
  if (!row) return null;
  if (rules?.courseTeeId && row.id === rules.courseTeeId) return null;
  const courseId = rules?.courseId ?? eventCourseId ?? null;
  if (!courseId || row.course_id !== courseId) return null;
  return toPlayerTee(row);
}

/**
 * Rules for course handicaps: the competition's rules, or before they exist the event's default
 * tee (so the event page and tee sheet show course handicaps from day one).
 */
export function rulesWithDefaultTee(rules: CompetitionRules | null, defaultTee: CourseTeeRow | null | undefined): CompetitionRules {
  if (rules) return rules;
  if (!defaultTee) return defaultRules;
  const tee = toPlayerTee(defaultTee);
  return {
    ...defaultRules,
    courseId: defaultTee.course_id,
    courseRating: tee.courseRating,
    courseTeeId: tee.id,
    pars: tee.pars,
    slopeRating: tee.slopeRating,
    strokeIndex: tee.strokeIndex,
    teeName: tee.name,
  };
}

/** Playing handicap of an index on the player's tee (course handicap x allowance). */
export function playingHandicapOnTee(rules: CompetitionRules, tee: PlayerTee | null | undefined, index: number | null) {
  return playingHandicapFor(rulesForTee(rules, tee), index);
}

const femalePrefixes = ["นาง", "นางสาว", "น.ส.", "น.ส", "นส.", "ด.ญ.", "ด.ญ", "เด็กหญิง", "mrs", "mrs.", "ms", "ms.", "miss"];
const malePrefixes = ["นาย", "ด.ช.", "ด.ช", "เด็กชาย", "mr", "mr."];

/**
 * Gender from the Thai title prefix copied from the association directory. Only the plain
 * prefixes are trusted; ranks and titles (ดร., พล.ต.ท., ว่าที่ ร.ต.) and an empty prefix give null,
 * and those players are set by hand.
 */
export function genderFromTitlePrefix(prefix: string | null | undefined): "female" | "male" | null {
  const value = (prefix ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!value) return null;
  if (femalePrefixes.includes(value)) return "female";
  if (malePrefixes.includes(value)) return "male";
  return null;
}
