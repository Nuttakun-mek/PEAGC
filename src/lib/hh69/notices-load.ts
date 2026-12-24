import "server-only";

import type { PostgrestError } from "@supabase/supabase-js";

import { hh69AdminRoundLabel } from "./admin";
import type { Hh69Db } from "./admin-data";
import { type Hh69NoticeAudience, type Hh69NoticeClass, type Hh69NoticeTarget, hh69NoticePerson } from "./notices";
import type { Hh69Booking, Hh69Round } from "./types";
import { classTimeLabel } from "./waits";

type Loaded<T> = { data: T; error: PostgrestError | null };

/** A notice as the project page lists it (hh69.notices). */
export type Hh69NoticeRow = {
  audience: Hh69NoticeAudience;
  audience_label: string;
  created_at: string;
  id: string;
  in_app: number;
  not_linked: number;
  not_linked_bookings: string[];
  subject: string;
};

const NOTICE_COLUMNS = "id, audience, audience_label, subject, in_app, not_linked, not_linked_bookings, created_at";

/** Every active learner with the member a notice would reach (null = staff must call). */
export async function hh69LoadNoticeTargets(db: Hh69Db, cohortId: string, bookings: readonly Hh69Booking[]): Promise<Loaded<Hh69NoticeTarget[]>> {
  const { data, error } = await db.rpc("notice_targets", { target_cohort: cohortId });
  const memberOf = new Map(((data ?? []) as { booking_id: string; member_id: string | null }[]).map((row) => [row.booking_id, row.member_id]));
  const targets = bookings
    .filter((row) => !row.cancelled_at && !row.anonymized_at && memberOf.has(row.id))
    .map((row) => ({ bookingId: row.id, memberId: memberOf.get(row.id) ?? null, person: hh69NoticePerson(row.emp_id), roundId: row.round_id }));
  return { data: targets, error };
}

/** Classes still to come (and those of the last week) that can be chosen, oldest first. */
export async function hh69LoadNoticeClasses(db: Hh69Db, cohortId: string, rounds: readonly Hh69Round[], nowMs: number): Promise<Loaded<Hh69NoticeClass[]>> {
  const { data, error } = await db
    .from("sessions")
    .select("id, round_id, kind, is_extra, session_index, starts_at, seats(booking_id, status)")
    .eq("cohort_id", cohortId)
    .eq("status", "scheduled")
    .gte("starts_at", new Date(nowMs - 7 * 86_400_000).toISOString())
    .order("starts_at", { ascending: true })
    .order("id")
    .limit(300);
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  type Row = { id: string; is_extra: boolean; kind: string; round_id: string | null; seats: { booking_id: string; status: string }[] | null; session_index: number | null; starts_at: string };
  const classes = ((data ?? []) as Row[]).map((row) => {
    const round = row.round_id ? roundById.get(row.round_id) : undefined;
    const what = row.kind === "regular" ? `ครั้งที่ ${row.session_index}` : row.is_extra ? "คาบเพิ่ม" : "คาบชดเชย";
    const coach = round?.coach ? ` · ${round.coach}` : "";
    return {
      bookingIds: (row.seats ?? []).filter((seat) => seat.status !== "cancelled").map((seat) => seat.booking_id),
      id: row.id,
      label: `${classTimeLabel(row.starts_at)} · ${what}${coach}`,
      roundId: row.round_id,
      startsAt: row.starts_at,
    };
  });
  return { data: classes, error };
}

/** The latest notices of a project, newest first. */
export async function hh69LoadNotices(db: Hh69Db, cohortId: string, limit = 10): Promise<Loaded<Hh69NoticeRow[]>> {
  const { data, error } = await db.from("notices").select(NOTICE_COLUMNS).eq("cohort_id", cohortId).order("created_at", { ascending: false }).order("id").limit(limit);
  return { data: (data ?? []) as Hh69NoticeRow[], error };
}

/** One notice of the project (the one just sent, for its call list). */
export async function hh69LoadNotice(db: Hh69Db, cohortId: string, noticeId: string): Promise<Loaded<Hh69NoticeRow | null>> {
  const { data, error } = await db.from("notices").select(NOTICE_COLUMNS).eq("cohort_id", cohortId).eq("id", noticeId).maybeSingle();
  return { data: (data ?? null) as Hh69NoticeRow | null, error };
}

/** Who a notice goes to, in words, for the list ("กลุ่ม ทุกวันจันทร์ 17:00–18:00 น. …"). */
export function hh69NoticeGroupLabel(round: Pick<Hh69Round, "coach" | "ends_at" | "starts_at" | "weekdays">) {
  return `กลุ่ม ${hh69AdminRoundLabel(round)} · ${round.coach}`;
}
