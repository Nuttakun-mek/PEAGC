// Daily lesson jobs (src/app/api/cron/lessons/route.ts). Every step is idempotent, so a missed or
// repeated run is harmless. Steps run in order and one failure does not stop the others.
//   expire_lesson_offers    offers past their deadline -> back of the queue / dropped, next offered
//   mark_lesson_no_shows    still 'booked' 30 min after the end -> 'no_show' (last 7 days)
//   expire_lesson_credits   expired packages -> 'expired', unused credits leave the ledger, warnings
//   queue_lesson_reminders  in-app reminder for tomorrow's lessons (once per booking)
//   queue_event_reminders   in-app reminder for tomorrow's events (once per confirmed / paid
//                           registration, events module on); runs here because this job already
//                           runs daily, the evening before: at some minute between 18:00 and
//                           18:59 Bangkok (Vercel's Hobby plan picks the minute)
import { classifyDbError } from "../supabase/errors";

export const lessonCronSteps = [
  "expire_lesson_offers",
  "mark_lesson_no_shows",
  "expire_lesson_credits",
  "queue_lesson_reminders",
  "queue_event_reminders",
] as const;

/**
 * Run after the steps above, in schema hh69:
 *   sweep_waits             project groups with a free place and a queue: the place came free too
 *                           close to a class to give it out then, and that class is over now
 *   queue_class_reminders   in-app reminder of tomorrow's project classes (once per seat); last, so a
 *                           place the queue just got is included
 */
export const projectCronSteps = ["sweep_waits", "queue_class_reminders"] as const;

export type LessonCronStep = (typeof lessonCronSteps | typeof projectCronSteps)[number];

/**
 * Steps added by a later migration (20261126090000_lesson_requests_reminders.sql,
 * 20261222090000_hh69_self_service.sql, 20261222190000_project_class_care.sql): until it is applied the function does not exist, which is
 * reported as skipped instead of failing the run.
 */
const laterMigrationSteps = new Set<LessonCronStep>(["queue_event_reminders", "sweep_waits", "queue_class_reminders"]);

/** PGRST106: the hh69 schema itself is not there for the API. */
const notInstalled = (error: NonNullable<RpcError>) => classifyDbError(error) === "schema-outdated" || error.code === "PGRST106";

type RpcError = { code?: string | null; message: string } | null;
export type LessonCronRpc<Step extends LessonCronStep = LessonCronStep> = (name: Step) => PromiseLike<{ data: unknown; error: RpcError }>;

export type LessonCronResult = {
  ok: boolean;
  steps: Array<{ code?: string; error?: string; ok: boolean; result?: unknown; skipped?: "schema-outdated"; step: LessonCronStep }>;
};

export function runLessonCron(rpc: LessonCronRpc<(typeof lessonCronSteps)[number]>) {
  return runSteps(lessonCronSteps, rpc);
}

export function runProjectCron(rpc: LessonCronRpc<(typeof projectCronSteps)[number]>) {
  return runSteps(projectCronSteps, rpc);
}

async function runSteps<Step extends LessonCronStep>(names: readonly Step[], rpc: LessonCronRpc<Step>): Promise<LessonCronResult> {
  const steps: LessonCronResult["steps"] = [];
  for (const step of names) {
    try {
      const { data, error } = await rpc(step);
      if (error && laterMigrationSteps.has(step) && notInstalled(error)) {
        steps.push({ ok: true, skipped: "schema-outdated", step });
        continue;
      }
      steps.push(
        error
          ? { ...(error.code ? { code: error.code } : {}), error: error.message, ok: false, step }
          : { ok: true, result: data, step },
      );
    } catch (error) {
      steps.push({ error: error instanceof Error ? error.message : String(error), ok: false, step });
    }
  }
  return { ok: steps.every((step) => step.ok), steps };
}

/** Constant-time comparison of the Authorization header with `Bearer ${secret}`. */
export function isAuthorizedCronRequest(header: string | null | undefined, secret: string | null | undefined) {
  if (!secret) return false;
  const expected = `Bearer ${secret}`;
  const actual = header ?? "";
  let diff = actual.length ^ expected.length;
  for (let index = 0; index < expected.length; index += 1) {
    diff |= expected.charCodeAt(index) ^ (actual.charCodeAt(index) || 0);
  }
  return diff === 0;
}
