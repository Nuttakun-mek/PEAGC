import "server-only";

import { randomUUID } from "node:crypto";

import { loadAdminEvent } from "@/lib/events/admin-event";
import { isConfirmed, isPairable } from "@/lib/events/pairing";
import type { BoardGroup, BoardPlayer } from "@/lib/events/pairing-board";
import { loadClubHandicaps } from "@/lib/scoring/club-handicap";
import { parseRules } from "@/lib/scoring/engine";
import { chooseHandicap } from "@/lib/scoring/handicap";
import { collectLoadErrors } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

type GroupRow = {
  capacity: number;
  event_score_links: { pairing_group_id: string } | null;
  flight: string | null;
  group_no: number;
  id: string;
  note: string | null;
  start_hole: number;
  tee_time: string | null;
};

type RegistrationRow = {
  checked_in_at: string | null;
  course_tee_id: string | null;
  created_at: string;
  declared_handicap: number | null;
  division: string | null;
  golf_course_tees: { name: string } | null;
  guest_name: string | null;
  id: string;
  member_id: string | null;
  members: { full_name: string; handicap: number | null; nickname: string | null; official_handicap_index: number | null } | null;
  pairing_group_id: string | null;
  status: string;
};

/** Everything the pairing page shows; null when the event is not in this club. The draw reads the same. */
export async function loadPairingBoard(supabase: Client, clubId: string, eventId: string) {
  const [event, groupResult, registrationResult, { data: competition }] = await Promise.all([
    loadAdminEvent(clubId, eventId),
    supabase
      .from("event_pairing_groups")
      .select("id, group_no, tee_time, start_hole, capacity, note, flight, event_score_links(pairing_group_id)")
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .order("group_no"),
    supabase
      .from("event_registrations")
      .select(
        "id, status, guest_name, member_id, pairing_group_id, checked_in_at, created_at, division, declared_handicap, course_tee_id, golf_course_tees(name), members(full_name, nickname, handicap, official_handicap_index)",
      )
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .limit(1000),
    supabase.from("competitions").select("rules").eq("club_id", clubId).eq("event_id", eventId).maybeSingle(),
  ]);
  if (!event) return null;

  const rows = ((registrationResult.data ?? []) as unknown as RegistrationRow[]).filter((row) => isPairable(row.status));
  const rules = parseRules(competition?.rules ?? null);
  // แต้มต่อชมรม as of this event, else what the club or the entrant gave.
  const clubHandicaps = await loadClubHandicaps(
    supabase,
    clubId,
    rows.flatMap((row) => (row.member_id ? [{ id: row.member_id, manual: row.members?.handicap ?? null }] : [])),
    { before: event.eventDate },
  );

  const players = rows.map((row): BoardPlayer => {
    const { members: member } = row;
    const club = clubHandicaps.get(row.member_id ?? "")?.index ?? null;
    const manual = member?.handicap ?? row.declared_handicap;
    const chosen = chooseHandicap(rules.handicapSource === "official" ? "official" : "club", { club, manual, official: member?.official_handicap_index ?? null });
    const name = member?.full_name ?? row.guest_name ?? "ผู้เล่น";
    return {
      checkedIn: Boolean(row.checked_in_at),
      createdAt: row.created_at,
      division: row.division ?? "",
      groupId: row.pairing_group_id,
      handicap: chosen.value ?? club ?? manual,
      id: row.id,
      isMember: Boolean(row.member_id),
      name: member?.nickname ? `${name} (${member.nickname})` : name,
      tee: row.course_tee_id && row.course_tee_id !== event.courseTeeId ? (row.golf_course_tees?.name ?? null) : null,
      unpaid: isConfirmed(row.status) ? null : row.status === "payment_review" ? "รอตรวจสลิป" : "ค้างชำระ",
    };
  });

  return {
    error: collectLoadErrors("admin.pairing", [
      { error: groupResult.error, label: "ก๊วน" },
      { error: registrationResult.error, label: "ผู้เล่น" },
    ]),
    event,
    groups: ((groupResult.data ?? []) as unknown as GroupRow[]).map(
      (row): BoardGroup => ({
        capacity: row.capacity,
        flight: row.flight,
        hasScoreLink: Boolean(row.event_score_links),
        id: row.id,
        no: row.group_no,
        note: row.note,
        startHole: row.start_hole,
        teeTime: row.tee_time?.slice(0, 5) ?? null,
      }),
    ),
    /** Names this reading, so the board can tell a page shown again by the Back button from a new one. */
    loadId: randomUUID(),
    players: players.sort((a, b) => (a.handicap ?? 99) - (b.handicap ?? 99) || a.name.localeCompare(b.name, "th")),
    ranges: rules.flights,
  };
}
