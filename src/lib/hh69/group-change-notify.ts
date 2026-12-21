import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { logDbError } from "@/lib/supabase/errors";

import { type Hh69Db, HH69_ROUND_COLUMNS } from "./admin-data";
import { groupChangePeople, groupMovedNotice, groupmatesNotice } from "./group-change";
import type { Hh69Round } from "./types";

type Change = { actorUserId: string | null; cohortId: string; fromRoundId: string; movedBookingIds: string[]; toRoundId: string };
export type GroupChangeResult = { state: "failed" } | { state: "sent"; told: number; total: number } | { state: "skipped" };

/**
 * In-app notifications after staff moved or swapped learners (call it once the move is saved). Goes to
 * the learners who moved and to those who stay in both groups, when they are linked to a member with a
 * login; the counts tell staff how many they must reach themselves. Test projects tell nobody.
 * Runs in the staff member's session (the same roles may write member_notifications). Never throws:
 * the move stands even when the notices fail.
 */
export async function notifyGroupChange(supabase: SupabaseClient, db: Hh69Db, change: Change): Promise<GroupChangeResult> {
  try {
    const [cohort, rounds, bookings, seats] = await Promise.all([
      db.from("cohorts").select("id, club_id, title, is_test").eq("id", change.cohortId).maybeSingle(),
      db.from("rounds").select(HH69_ROUND_COLUMNS).in("id", [change.fromRoundId, change.toRoundId]),
      db.from("bookings").select("id, round_id").in("round_id", [change.fromRoundId, change.toRoundId]).is("cancelled_at", null).is("anonymized_at", null),
      db
        .from("seats")
        .select("booking_id, sessions!inner(starts_at, round_id)")
        .in("booking_id", change.movedBookingIds)
        .eq("status", "booked")
        .gt("sessions.starts_at", new Date().toISOString()),
    ]);
    const readError = cohort.error ?? rounds.error ?? bookings.error ?? seats.error;
    if (readError || !cohort.data) {
      logDbError("hh69.group_change read", readError);
      return { state: "failed" };
    }
    if (cohort.data.is_test) return { state: "skipped" };
    const { club_id: clubId, title } = cohort.data as { club_id: string; title: string };

    const affected = (bookings.data ?? []) as { id: string; round_id: string }[];
    const { data: links, error: linkError } = await supabase
      .from("lesson_applicant_links")
      .select("booking_id, member_id, members!inner(user_id, archived_at)")
      .eq("status", "linked")
      .in("booking_id", affected.map((booking) => booking.id));
    if (linkError) {
      logDbError("hh69.group_change links", linkError);
      return { state: "failed" };
    }
    const memberOf = new Map<string, string>();
    for (const link of (links ?? []) as unknown as { booking_id: string; member_id: string; members: { archived_at: string | null; user_id: string | null } }[]) {
      if (link.members.user_id && !link.members.archived_at) memberOf.set(link.booking_id, link.member_id);
    }

    const roundById = new Map(((rounds.data ?? []) as Hh69Round[]).map((round) => [round.id, round]));
    const roundOf = new Map(affected.map((booking) => [booking.id, booking.round_id]));
    const nextOf = new Map<string, string>();
    for (const seat of (seats.data ?? []) as unknown as { booking_id: string; sessions: { round_id: string | null; starts_at: string } }[]) {
      if (seat.sessions.round_id !== roundOf.get(seat.booking_id)) continue; // a make-up class is not the new group
      const known = nextOf.get(seat.booking_id);
      if (!known || seat.sessions.starts_at < known) nextOf.set(seat.booking_id, seat.sessions.starts_at);
    }

    const moved = new Set(change.movedBookingIds);
    const people = groupChangePeople(affected.map(({ id }) => ({ bookingId: id, memberId: memberOf.get(id) ?? null, moved: moved.has(id) })));
    const rows = people.flatMap((person) => {
      const round = roundById.get(roundOf.get(person.bookingId) ?? "");
      if (!person.memberId || !round) return [];
      const notice = person.moved ? groupMovedNotice(title, round, nextOf.get(person.bookingId) ?? null) : groupmatesNotice(title);
      return [
        {
          ...notice,
          channel: "system",
          club_id: clubId,
          created_by: change.actorUserId,
          member_id: person.memberId,
          metadata: { booking_id: person.bookingId, link: "/member#project-lessons", trigger: person.moved ? "hh69.group_moved" : "hh69.groupmates_changed" },
          notification_type: "lesson_update",
          status: "queued",
        },
      ];
    });
    if (rows.length) {
      const { error } = await supabase.from("member_notifications").insert(rows);
      if (error) {
        logDbError("hh69.group_change insert", error);
        return { state: "failed" };
      }
    }
    return { state: "sent", told: rows.length, total: people.length };
  } catch (error) {
    console.error("[hh69] group change notice:", error instanceof Error ? error.message : String(error));
    return { state: "failed" };
  }
}
