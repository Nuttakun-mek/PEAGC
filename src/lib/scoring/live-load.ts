import "server-only";

import type { ScoringData } from "@/lib/scoring/data";
import { type CardHoles, type GroupCard, filledHoles, groupCard } from "@/lib/scoring/group-card";
import type { LiveInput, LiveState } from "@/lib/scoring/live";
import { logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** What a group typed on the phone, before (or since) it was handed in. */
export type LiveCard = CardHoles & { submittedEntryId: string | null; updatedAt: string };

/** Working cards of an event, by registration. Staff or service-role client. */
export async function loadLiveCards(client: Client, eventId: string) {
  const { data, error } = await client
    .from("live_score_cards")
    .select("event_registration_id, strokes, pickups, submitted_entry_id, updated_at, competitions!inner(event_id)")
    .eq("competitions.event_id", eventId)
    .limit(1000);
  if (error) logDbError("live.cards", error);
  const rows = (data ?? []) as { event_registration_id: string; pickups: boolean[]; strokes: (number | null)[]; submitted_entry_id: string | null; updated_at: string }[];
  return new Map<string, LiveCard>(
    rows.map((row) => [
      row.event_registration_id,
      { pickups: row.pickups, strokes: row.strokes, submittedEntryId: row.submitted_entry_id, updatedAt: row.updated_at },
    ]),
  );
}

/** Every player's card as it stands now, by registration (see groupCard). */
export function currentCards(data: ScoringData, live: Map<string, LiveCard>) {
  return new Map<string, GroupCard>(
    data.players.map(({ registrationId }) => {
      const latest = data.latestEntry.get(registrationId);
      const confirmed = data.verified.get(registrationId);
      const card = groupCard({
        confirmations: latest && data.confirmations.get(latest.id),
        latest,
        registrationId,
        verified: confirmed ? data.entryById.get(confirmed) : undefined,
        working: live.get(registrationId),
      });
      return [registrationId, card];
    }),
  );
}

function stateOf(card: GroupCard): LiveState {
  if (card.verified) return "verified";
  if (card.handedIn) return "submitted";
  return filledHoles(card) ? "playing" : "not_started";
}

/** The field for the live standings, half-played cards included. */
export function liveInputs(data: ScoringData, cards: Map<string, GroupCard>, displayName: (player: ScoringData["players"][number]) => string): LiveInput[] {
  return data.players.flatMap((player) => {
    const card = cards.get(player.registrationId);
    if (!card) return [];
    return [{
      division: player.division,
      handicapIndex: player.handicapUsed.value,
      id: player.registrationId,
      name: displayName(player),
      pickups: card.pickups,
      state: stateOf(card),
      strokes: card.strokes,
      tee: player.tee,
    }];
  });
}
