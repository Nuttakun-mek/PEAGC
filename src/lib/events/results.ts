import "server-only";

import type { SelectionResult } from "@/lib/entries/labels";
import { prizeOrder, prizeTitle } from "@/lib/events/prizes";
import { PUBLIC_EVENT_STATUSES, publicPlayerName } from "@/lib/events/public";
import { type ResultsGroup, rankedOn, resultsGroups } from "@/lib/events/results-format";
import { NO_DIVISION, type Leaderboard, parseRules } from "@/lib/scoring/engine";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";
import { logDbError } from "@/lib/supabase/errors";

// The end of a competition for people without a session: the public results page and the entrant's
// own page. Both read with the service role, so this file decides what may leave the server: only
// what has been announced, short names, and never an entry number.

type Person = { guest_name: string | null; members: { full_name: string; nickname: string | null } | null };
type Competition = { leaderboard_snapshots: { rows: Leaderboard }[]; published_at: string | null; rules: unknown; status: string };

const NEWEST_SNAPSHOT = "competitions.leaderboard_snapshots";

const shortName = (person: Person | undefined) => publicPlayerName(person?.members?.full_name ?? person?.guest_name, person?.members?.nickname);

/** The announced leaderboard; null while the cards are still being confirmed. */
function announcedBoard(competition: Competition | null) {
  const board = competition?.status === "published" ? competition.leaderboard_snapshots[0]?.rows : undefined;
  return board?.overall ? { board, publishedAt: competition!.published_at, rules: parseRules(competition!.rules) } : null;
}

export type PublicPick = { groupNo: number | null; name: string; /** Null until the results are announced too. */ score: number | null };

export type PublicResults = {
  prizes: { title: string; winner: string }[];
  /** Null until the results are announced. */
  results: { heading?: string; label: string; publishedAt: string | null; tables: ResultsGroup[] } | null;
  /** Null until the list is announced. The people who were not chosen are never in here. */
  selection: { name: string; reserve: PublicPick[]; selected: PublicPick[] }[] | null;
};

/** Reads one event; the page has loaded the event itself and checked that it is public. Null = could not be read. */
export async function loadPublicResults(eventId: string): Promise<PublicResults | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !hasSupabasePublicConfig() || !process.env.SUPABASE_SECRET_KEY) return null;
  const admin = createAdminClient();
  const [event, people] = await Promise.all([
    admin
      .from("events")
      .select(
        "entry_divisions, selection_enabled, selection_published_at, event_selections(registration_id, result, position), competitions(status, rules, published_at, leaderboard_snapshots(rows)), event_prizes(category, rank, flight, label, guest_name, event_registration_id, members(full_name, nickname))",
      )
      .eq("id", eventId)
      .order("position", { referencedTable: "event_selections" })
      .order("version", { ascending: false, referencedTable: NEWEST_SNAPSHOT })
      .limit(1, { referencedTable: NEWEST_SNAPSHOT })
      .maybeSingle(),
    admin
      .from("event_registrations")
      .select("id, division, guest_name, members(full_name, nickname), event_pairing_groups(group_no)")
      .eq("event_id", eventId)
      .neq("status", "cancelled")
      .limit(1000),
  ]);
  for (const { error } of [event, people]) if (error) logDbError("public.results", error);
  if (event.error || people.error || !event.data) return null;

  const row = event.data as unknown as {
    competitions: Competition | null;
    entry_divisions: string[] | null;
    event_prizes: (Person & { category: string; event_registration_id: string | null; flight: string | null; label: string | null; rank: number })[];
    event_selections: { registration_id: string; result: SelectionResult }[];
    selection_enabled: boolean;
    selection_published_at: string | null;
  };
  const byId = new Map(
    (people.data as unknown as (Person & { division: string | null; event_pairing_groups: { group_no: number } | null; id: string })[]).map((person) => [
      person.id,
      { division: person.division, groupNo: person.event_pairing_groups?.group_no ?? null, name: shortName(person) },
    ]),
  );
  const announced = announcedBoard(row.competitions);
  const ranking = announced ? rankedOn[announced.rules.format] : null;

  let selection: PublicResults["selection"] = null;
  if (row.selection_enabled && row.selection_published_at) {
    const scores = new Map(announced?.board.overall.map((result) => [result.id, ranking!.of(result)]));
    const divisions = row.entry_divisions?.length ? [...row.entry_divisions, NO_DIVISION] : [""];
    const picked = (division: string, wanted: SelectionResult) =>
      row.event_selections.flatMap(({ registration_id: id, result }) => {
        const person = byId.get(id);
        if (result !== wanted || !person) return [];
        const own = divisions.length > 1 ? (divisions.find((name) => name === person.division) ?? NO_DIVISION) : "";
        return own === division ? [{ groupNo: person.groupNo, name: person.name, score: scores.get(id) ?? null }] : [];
      });
    selection = divisions
      .map((name) => ({ name, reserve: picked(name, "reserve"), selected: picked(name, "selected") }))
      .filter((division) => division.selected.length || division.reserve.length);
  }

  return {
    // Prizes give the result away, so they wait for it. An event without a competition has only these.
    prizes: announced || !row.competitions
      ? prizeOrder(row.event_prizes).map((prize) => ({
          title: prizeTitle(prize),
          winner: prize.members ? shortName(prize) : (byId.get(prize.event_registration_id ?? "")?.name ?? shortName(prize)),
        }))
      : [],
    results: announced && {
      heading: ranking!.heading,
      label: ranking!.label,
      publishedAt: announced.publishedAt,
      tables: resultsGroups(announced.rules, announced.board, (result) => {
        const person = byId.get(result.id);
        return { groupNo: person?.groupNo ?? null, name: person?.name ?? publicPlayerName(result.name) };
      }),
    },
    selection,
  };
}

export type EntrantResult = {
  /** The public results page; null once it is closed to everybody (the event was archived or cancelled). */
  resultsPath: string | null;
  selection: { mustJoin: boolean; note: string | null; position: number | null; result: SelectionResult } | null;
  /** `group`: the division or flight the place counts in, "" = everybody. */
  standing: { group: string; label: string; of: number; rank: number; score: number | null } | null;
};

/** One entrant's own result, as far as it has been announced; null = nothing to show yet. The page has checked who is looking. */
export async function loadEntrantResult(registrationId: string): Promise<EntrantResult | null> {
  const newest = `events.${NEWEST_SNAPSHOT}`;
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select(
      "status, member_id, event_selections(result, note, position), events(id, status, archived_at, require_club_member, selection_enabled, selection_published_at, competitions(status, rules, published_at, leaderboard_snapshots(rows)))",
    )
    .eq("id", registrationId)
    .order("version", { ascending: false, referencedTable: newest })
    .limit(1, { referencedTable: newest })
    .maybeSingle();
  if (error) logDbError("entry.result", error);
  if (!data || data.status === "cancelled") return null;
  const row = data as unknown as {
    event_selections: { note: string | null; position: number | null; result: SelectionResult } | null;
    events: {
      archived_at: string | null;
      competitions: Competition | null;
      id: string;
      require_club_member: boolean;
      selection_enabled: boolean;
      selection_published_at: string | null;
      status: string;
    };
    member_id: string | null;
  };
  const { event_selections: choice, events: event } = row;

  const announced = announcedBoard(event.competitions);
  const own = announced?.board.overall.find((result) => result.id === registrationId);
  const flight = announced?.board.flights.find((item) => item.name === own?.flight);
  const rank = flight ? own?.flightRank : own?.rank;
  const standing =
    announced && own && rank
      ? {
          group: flight ? (announced.rules.flightBy === "division" ? flight.name : `ไฟลท์ ${flight.name}`) : "",
          label: rankedOn[announced.rules.format].label,
          of: (flight?.players ?? announced.board.overall).filter((player) => player.rank !== null).length,
          rank,
          score: rankedOn[announced.rules.format].of(own),
        }
      : null;
  const selection =
    choice && event.selection_enabled && event.selection_published_at
      ? { ...choice, mustJoin: event.require_club_member && !row.member_id && choice.result !== "not_selected" }
      : null;
  const isPublic = !event.archived_at && PUBLIC_EVENT_STATUSES.includes(event.status);
  return standing || selection ? { resultsPath: isPublic ? `/events/${event.id}/results` : null, selection, standing } : null;
}
