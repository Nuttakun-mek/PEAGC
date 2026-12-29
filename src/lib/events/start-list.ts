import "server-only";

import { cache } from "react";

import { isPairable } from "@/lib/events/pairing";
import { PUBLIC_EVENT_STATUSES, publicPlayerName, venueText } from "@/lib/events/public";
import { hh69TodayInBangkok } from "@/lib/hh69/calendar";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

import { type StartGroup, byStart, ownGroupView } from "./start-list-view";

// The draw as players see it. These pages have no sign-in, so they are read with the service role:
// only what they may show leaves this file (short names, division; no entry number, phone or code).

type PlayerRow = { division: string | null; guest_name: string | null; id: string; members: { full_name: string; nickname: string | null } | null; status: string };
type GroupRow = { event_registrations: PlayerRow[]; group_no: number; start_hole: number; tee_time: string | null };

const groupColumns = "group_no, tee_time, start_hole, event_registrations(id, status, division, guest_name, members(full_name, nickname))";

/** A failed read must not look like "no such event": the error page asks to try again. */
function stopOn(error: Parameters<typeof logDbError>[1]) {
  if (!error) return;
  logDbError("public.start_list", error);
  throw new Error("could not read the start list");
}

function toGroup(row: GroupRow, without?: string): StartGroup {
  return {
    no: row.group_no,
    players: row.event_registrations
      .filter((player) => isPairable(player.status) && player.id !== without)
      .map((player) => ({ division: player.division, name: publicPlayerName(player.members?.full_name ?? player.guest_name, player.members?.nickname) }))
      .sort((a, b) => a.name.localeCompare(b.name, "th")),
    startHole: row.start_hole,
    teeTime: row.tee_time?.slice(0, 5) ?? null,
  };
}

/** The event with its groups in playing order; null when it has no public page. `groups` is null until staff publish the draw. */
export const loadStartList = cache(async (eventId: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return null;
  const { data, error } = await createAdminClient()
    .from("events")
    .select(`id, name, status, archived_at, event_date, venue, pairing_published_at, golf_courses(name, province), event_pairing_groups(${groupColumns})`)
    .eq("id", eventId)
    .maybeSingle();
  stopOn(error);
  if (!data || data.archived_at || !PUBLIC_EVENT_STATUSES.includes(data.status)) return null;
  const course = data.golf_courses as unknown as { name: string; province: string | null } | null;
  const groups = (data.event_pairing_groups as unknown as GroupRow[]).map((row) => toGroup(row));
  return {
    eventDate: data.event_date as string,
    groups: data.pairing_published_at ? groups.filter((group) => group.players.length).sort(byStart) : null,
    id: data.id as string,
    name: data.name as string,
    place: venueText({ courseName: course?.name ?? null, province: course?.province ?? null, venue: data.venue }),
  };
});

/**
 * One entrant's own group, with the others in it; null when there is nothing to show (ownGroupView).
 * `group` null = the draw is published, but they are in no group.
 */
export async function loadEntrantGroup(registrationId: string) {
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select(`status, events(id, status, event_date, entry_mode, pairing_published_at), event_pairing_groups(${groupColumns})`)
    .eq("id", registrationId)
    .maybeSingle();
  stopOn(error);
  if (!data || !isPairable(data.status)) return null;
  const event = data.events as unknown as { entry_mode: string; event_date: string; id: string; pairing_published_at: string | null; status: string };
  const row = data.event_pairing_groups as unknown as GroupRow | null;
  const view = ownGroupView({ entryMode: event.entry_mode, eventDate: event.event_date, published: Boolean(event.pairing_published_at), status: event.status }, row !== null, hh69TodayInBangkok());
  return view && { ...view, eventId: event.id, group: row && toGroup(row, registrationId) };
}
