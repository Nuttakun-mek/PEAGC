import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { expireMemberPoints } from "@/lib/points/expiry-job";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

export const maxDuration = 60;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Daily membership job (Vercel cron, 01:00 Bangkok). Idempotent; safe to run again the same day.
 *   1. run_membership_daily(): expire memberships past their end date, queue one renewal reminder
 *      per end date (membership_expiring), suspend members out of the association directory longer
 *      than the grace period, and restore those who came back.
 *   2. แต้มสะสม older than 12 months expire first-in-first-out (src/lib/points).
 *   3. PDPA: applications turned down more than 90 days ago have their personal data erased
 *      (erase_rejected_applicants), and their profile photos are removed from storage.
 *   4. PDPA: competition entries of people who never became members lose their personal data
 *      90 days after the event (erase_event_entries). Entries of members stay as their history.
 */
/** Step 3. Counts only in the result: no names, paths or ids reach the log. */
async function eraseRejectedApplicants(admin: ReturnType<typeof createAdminClient>) {
  const { data, error } = await admin.rpc("erase_rejected_applicants", { p_now: null });
  if (error) {
    if (classifyDbError(error) === "schema-outdated") return { error: false, erased: 0, photos: 0, skipped: true };
    logDbError("cron.membership erase", error);
    return { error: true, erased: 0, photos: 0 };
  }
  const result = (data ?? {}) as { avatar_folders?: string[]; erased?: number };
  let photos = 0;
  let photoError = false;
  for (const folder of result.avatar_folders ?? []) {
    const bucket = admin.storage.from("member-avatars");
    const { data: files, error: listError } = await bucket.list(folder, { limit: 100 });
    if (listError) {
      photoError = true;
      continue;
    }
    const paths = (files ?? []).map((file) => `${folder}/${file.name}`);
    if (!paths.length) continue;
    const { error: removeError } = await bucket.remove(paths);
    if (removeError) photoError = true;
    else photos += paths.length;
  }
  if (photoError) console.error("[cron.membership] some profile photos of erased applications could not be removed");
  return { error: photoError, erased: result.erased ?? 0, photos };
}

/** Step 4. */
async function eraseOldEntries(admin: ReturnType<typeof createAdminClient>) {
  const { data, error } = await admin.rpc("erase_event_entries", { p_event: null });
  if (error) logDbError("cron.membership entries", error);
  // The function answers -1 when it refuses.
  const failed = Boolean(error) || data < 0;
  return { erased: failed ? 0 : (data as number), error: failed };
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: lifecycle, error } = await admin.rpc("run_membership_daily", { p_today: null });
  if (error) {
    logDbError("cron.membership daily", error);
    if (classifyDbError(error) === "schema-outdated") {
      return NextResponse.json({ error: "migration-not-applied", skipped: true });
    }
    return NextResponse.json({ error: "membership-daily-failed" }, { status: 500 });
  }

  const points = await expireMemberPoints(admin);
  const erase = await eraseRejectedApplicants(admin);
  const entries = await eraseOldEntries(admin);
  const result = { entries, erase, lifecycle, points };
  console.info("[cron.membership]", JSON.stringify(result));
  return NextResponse.json(result, { status: points.error || erase.error || entries.error ? 500 : 200 });
}
