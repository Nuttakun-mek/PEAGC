import { NextResponse } from "next/server";

import { isAuthorizedCronRequest, runLessonCron, runProjectCron } from "@/lib/lessons/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

export const maxDuration = 60;

/**
 * Daily lesson jobs (Vercel Cron, see vercel.json): expire waitlist offers, mark no-shows, expire
 * credits + warn before expiry, queue tomorrow's lesson reminders, and tomorrow's event reminders
 * (it already runs the evening before, at some minute between 18:00 and 18:59 Bangkok); then the queues of the project groups. Every step is idempotent and runs as
 * the service role (the RPCs treat a call without a user as the system).
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const lessons = await runLessonCron((step) => admin.rpc(step));
  const projects = await runProjectCron((step) => admin.schema("hh69").rpc(step));
  const result = { ok: lessons.ok && projects.ok, steps: [...lessons.steps, ...projects.steps] };

  for (const step of result.steps) {
    if (!step.ok) {
      logDbError(`cron.lessons ${step.step}`, { code: step.code, message: step.error ?? "failed" });
    }
  }

  // Before the lessons v2 migration is applied every step fails with "function does not exist".
  const schemaOutdated = lessons.steps
    .filter((step) => !step.skipped)
    .every((step) => !step.ok && classifyDbError({ code: step.code, message: step.error }) === "schema-outdated");

  return NextResponse.json(
    { ...result, ...(schemaOutdated ? { error: "schema-outdated" } : {}) },
    { status: result.ok ? 200 : 500 },
  );
}
