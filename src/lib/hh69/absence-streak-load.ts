import "server-only";

import { type AbsenceLearner, type AbsenceRow, type AbsenceSession, hh69AbsenceStreaks } from "./absence-streak";
import { hh69SchemaMissing } from "./admin";
import type { Hh69Db } from "./admin-data";
import { loadClassLearners } from "./class-learners";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

/**
 * The finished, not cancelled classes of a project (optionally only some groups) with their seats,
 * for "ขาดเรียนติดกัน". Read with the caller's session, so RLS decides what they may see.
 */
export async function hh69LoadFinishedClasses(db: Hh69Db, cohortId: string, nowIso: string, roundIds?: readonly string[]) {
  return fetchAllRows<AbsenceSession>((from, to) => {
    let query = db
      .from("sessions")
      .select("id, round_id, starts_at, ends_at, status, seats(booking_id, status)")
      .eq("cohort_id", cohortId)
      .eq("status", "scheduled")
      .lte("ends_at", nowIso);
    if (roundIds) query = query.in("round_id", roundIds.length ? [...roundIds] : ["00000000-0000-0000-0000-000000000000"]);
    return query.order("starts_at", { ascending: false }).order("id").range(from, to);
  });
}

/**
 * For /coach: the instructor's own finished classes of the last 90 days and the learners in them
 * (names and phone come from hh69.class_learners, which gives them only for the caller's own
 * classes), turned into "ขาดเรียนติดกัน" rows. Absences in other instructors' classes are not seen.
 */
export async function hh69LoadCoachAbsences(db: Hh69Db, coachId: string, nowMs: number) {
  const since = new Date(nowMs - 90 * 86_400_000).toISOString();
  const { data, error } = await db
    .from("sessions")
    .select("id, round_id, starts_at, ends_at, status, seats(id, booking_id, status)")
    .eq("coach_id", coachId)
    .eq("status", "scheduled")
    .gte("starts_at", since)
    .lte("ends_at", new Date(nowMs).toISOString())
    .order("starts_at", { ascending: false })
    .limit(1000);
  if (error) return { failed: !hh69SchemaMissing(error), rows: [] as AbsenceRow[] };
  const sessions = (data ?? []) as Array<AbsenceSession & { seats: Array<AbsenceSession["seats"][number] & { id: string }> | null }>;
  const people = await loadClassLearners(db, sessions.map((session) => session.id));
  const learners = new Map<string, AbsenceLearner>();
  for (const session of sessions) {
    for (const seat of session.seats ?? []) {
      const person = people.get(seat.id);
      if (!person || learners.has(seat.booking_id)) continue;
      learners.set(seat.booking_id, {
        anonymized_at: null,
        cancelled_at: null,
        first_name: person.first_name,
        id: seat.booking_id,
        last_name: person.last_name,
        nickname: person.nickname,
        phone: person.phone,
        round_id: session.round_id ?? "",
      });
    }
  }
  return {
    failed: false,
    rows: hh69AbsenceStreaks({ learners: [...learners.values()], nowMs, sessions: sessions.map((session) => ({ ...session, seats: session.seats ?? [] })) }),
  };
}
