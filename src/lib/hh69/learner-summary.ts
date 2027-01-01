/**
 * The learner's own course figures on their page (migration 20261223110000): how far they are,
 * the summary once the course is over, and which class they may still rate. Pure and unit-tested.
 */

import type { MyProject, MyProjectLesson } from "./project-flow";

/** public.my_course_progress row (hh69.booking_credits of the member's own application). */
export type CourseProgressRow = {
  absent: number;
  attended: number;
  awaiting_check_in: number;
  booking_id: string;
  cancelled_late: number;
  first_at: string | null;
  last_at: string | null;
  late: number;
  learner_name: string | null;
  makeup_granted: number;
  remaining: number;
  required: number;
  upcoming: number;
};

/** public.my_class_ratings row. */
export type ClassRatingRow = { comment: string | null; seat_id: string; stars: number; updated_at: string };

/** What the member pages get besides the classes themselves; absent where it cannot be read (staff viewing a member). */
export type LearnerExtras = {
  progress: Record<string, CourseProgressRow>;
  ratings: Record<string, ClassRatingRow>;
};

export type CourseSummary = {
  absent: number;
  cancelledLate: number;
  /** came on time or late: what counts towards the course */
  came: number;
  /** instructors of the classes held, in the order first met */
  coaches: string[];
  firstAt: string | null;
  /** no class left to come, every class held is ticked, nothing of the course left to place */
  finished: boolean;
  lastAt: string | null;
  late: number;
  /** absences the club gave a class back for */
  makeupGranted: number;
  notes: { at: string; note: string }[];
  onTime: number;
  /** 0–100, of the course length */
  percent: number;
  required: number;
};

const HELD = new Set(["absent", "attended", "late"]);
const CAME = new Set(["attended", "late"]);

/** Days after a class ends that its learner may still rate it (and change the rating). */
export const RATING_DAYS = 7;
const DAY = 86_400_000;

export function courseSummary(project: MyProject, row?: CourseProgressRow | null): CourseSummary {
  const held = project.lessons.filter((lesson) => HELD.has(lesson.status));
  const course = held.filter((lesson) => !lesson.extra);
  const unticked = project.lessons.some((lesson) => lesson.status === "booked");
  const came = row ? row.attended : project.attended;
  const late = row ? row.late : course.filter((lesson) => lesson.status === "late").length;
  const absent = row ? row.absent : project.absent;
  const required = row ? row.required : project.sessionCount;
  const remaining = row ? row.remaining : project.remaining;
  const finished =
    project.lessons.length > 0 && !unticked && !project.upcoming.length && remaining <= 0 && (row ? row.upcoming + row.awaiting_check_in === 0 : true) && came + absent > 0;
  const coaches: string[] = [];
  for (const lesson of held) {
    const name = lesson.coach?.trim();
    if (name && !coaches.includes(name)) coaches.push(name);
  }
  const times = held.map((lesson) => lesson.startsAt).sort();
  const ends = held.map((lesson) => lesson.endsAt).sort();
  return {
    absent,
    cancelledLate: row?.cancelled_late ?? 0,
    came,
    coaches,
    firstAt: row?.first_at ?? times[0] ?? null,
    finished,
    lastAt: row?.last_at ?? ends.at(-1) ?? null,
    late,
    makeupGranted: row ? row.makeup_granted : project.lessons.filter((lesson) => lesson.makeupGranted).length,
    notes: project.lessons.filter((lesson) => lesson.note).map((lesson) => ({ at: lesson.startsAt, note: lesson.note as string })),
    onTime: Math.max(0, came - late),
    percent: required > 0 ? Math.min(100, Math.round((came / required) * 100)) : 0,
    required,
  };
}

/** "เรียนแล้ว 6 จาก 10 คาบ". */
export function progressText(summary: Pick<CourseSummary, "came" | "required">) {
  return `เรียนแล้ว ${summary.came} จาก ${summary.required} คาบ`;
}

/** A class the learner came to that ended less than RATING_DAYS ago. */
export function canRate(lesson: Pick<MyProjectLesson, "endsAt" | "status">, nowMs: number) {
  const end = Date.parse(lesson.endsAt);
  return CAME.has(lesson.status) && end <= nowMs && nowMs <= end + RATING_DAYS * DAY;
}

/** The last class the learner may still rate and has not, with its project; null when there is none. */
export function latestUnrated(projects: readonly MyProject[], ratings: Record<string, ClassRatingRow>, nowMs: number) {
  let best: { lesson: MyProjectLesson; title: string } | null = null;
  for (const project of projects) {
    for (const lesson of project.lessons) {
      if (ratings[lesson.id] || !canRate(lesson, nowMs)) continue;
      if (!best || lesson.endsAt > best.lesson.endsAt) best = { lesson, title: project.title };
    }
  }
  return best;
}

/** Certificate file name: "certificate-2026-12-24.png". */
export function certificateFileName(lastAt: string | null) {
  return `certificate-${(lastAt ?? new Date().toISOString()).slice(0, 10)}.png`;
}
