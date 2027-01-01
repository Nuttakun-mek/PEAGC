/**
 * Learners' stars for project classes as staff read them on the reports page (migration
 * 20261223110000): averages per instructor and per project, and the latest comments, never with
 * the learner's name. Pure and unit-tested.
 */

/** public.class_rating_figures row. */
export type ClassRatingFigure = { average: number | string; label: string; ratings: number; scope: "coach" | "project" };

/** public.class_rating_comments row. */
export type ClassRatingComment = { class_day: string; coach: string; comment: string; project: string; stars: number };

export type RatingLine = { average: number; label: string; ratings: number };

/** Inclusive Bangkok dates of the report → [from, to) instants for the RPC. */
export function ratingPeriodBounds(from: string, to: string) {
  const end = new Date(`${to}T00:00:00+07:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { fromAt: new Date(`${from}T00:00:00+07:00`).toISOString(), toAt: end.toISOString() };
}

/** Rows → the two tables, most ratings first. */
export function ratingTables(rows: readonly ClassRatingFigure[]) {
  const pick = (scope: ClassRatingFigure["scope"]) =>
    rows
      .filter((row) => row.scope === scope)
      .map((row) => ({ average: Number(row.average), label: row.label, ratings: row.ratings }))
      .sort((a, b) => b.ratings - a.ratings || a.label.localeCompare(b.label, "th"));
  return { coaches: pick("coach"), projects: pick("project") };
}

/** "4.5" (one decimal, Thai digits not used). */
export function formatStars(value: number) {
  return (Math.round(value * 10) / 10).toFixed(1);
}

/** Preview (bypass mode). */
export const sampleRatingFigures: ClassRatingFigure[] = [
  { average: 4.6, label: "โปรตัวอย่าง หนึ่ง", ratings: 18, scope: "coach" },
  { average: 4.2, label: "โปรตัวอย่าง สอง", ratings: 9, scope: "coach" },
  { average: 4.5, label: "โครงการกอล์ฟตัวอย่าง", ratings: 27, scope: "project" },
];
export const sampleRatingComments: ClassRatingComment[] = [
  { class_day: "2026-12-20", coach: "โปรตัวอย่าง หนึ่ง", comment: "อธิบายเข้าใจง่าย อยากให้มีเวลาฝึกพัตต์มากขึ้น", project: "โครงการกอล์ฟตัวอย่าง", stars: 5 },
  { class_day: "2026-12-18", coach: "โปรตัวอย่าง สอง", comment: "ลูกบอลที่สนามไม่พอ ต้องรอนาน", project: "โครงการกอล์ฟตัวอย่าง", stars: 3 },
];
