import "server-only";

import type { ScoringData } from "@/lib/scoring/data";
import { HOLES } from "@/lib/scoring/engine";
import type { LiveInput, LiveState } from "@/lib/scoring/live";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export type LiveSettings = {
  /** The database has the live scoring migration. */
  available: boolean;
  boardHidden: boolean;
  playerScoring: boolean;
};

export type LiveCard = {
  pickups: boolean[];
  strokes: (number | null)[];
  submittedEntryId: string | null;
  updatedAt: string;
};

const off: LiveSettings = { available: false, boardHidden: false, playerScoring: false };

export async function loadLiveSettings(client: Client, competitionId: string | null | undefined): Promise<LiveSettings> {
  if (!competitionId) return { ...off, available: true };
  const { data, error } = await client
    .from("competitions")
    .select("player_scoring, live_board_hidden")
    .eq("id", competitionId)
    .maybeSingle();
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("live.settings", error);
    return off;
  }
  const row = data as { live_board_hidden: boolean; player_scoring: boolean } | null;
  return { available: true, boardHidden: Boolean(row?.live_board_hidden), playerScoring: Boolean(row?.player_scoring) };
}

/** Working cards of a competition, by registration. Staff or service-role client. */
export async function loadLiveCards(client: Client, competitionId: string | null | undefined) {
  const cards = new Map<string, LiveCard>();
  if (!competitionId) return cards;
  const { data, error } = await client
    .from("live_score_cards")
    .select("event_registration_id, strokes, pickups, submitted_entry_id, updated_at")
    .eq("competition_id", competitionId)
    .limit(1000);
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("live.cards", error);
    return cards;
  }
  for (const row of (data ?? []) as {
    event_registration_id: string;
    pickups: boolean[];
    strokes: (number | null)[];
    submitted_entry_id: string | null;
    updated_at: string;
  }[]) {
    cards.set(row.event_registration_id, {
      pickups: Array.from({ length: HOLES }, (_, i) => Boolean(row.pickups?.[i])),
      strokes: Array.from({ length: HOLES }, (_, i) => row.strokes?.[i] ?? null),
      submittedEntryId: row.submitted_entry_id,
      updatedAt: row.updated_at,
    });
  }
  return cards;
}

export function holesFilled(card: Pick<LiveCard, "pickups" | "strokes"> | undefined) {
  if (!card) return 0;
  return card.strokes.filter((value, i) => value !== null || card.pickups[i]).length;
}

/**
 * What each player has right now, best source first: their verified card; the group's working
 * card when it has changed since the last hand-in; their latest handed-in or staff-entered card;
 * else nothing yet.
 */
export function liveInputs(data: ScoringData, cards: Map<string, LiveCard>, displayName: (player: ScoringData["players"][number]) => string): LiveInput[] {
  return data.players.map((player) => {
    const base = { handicapIndex: player.handicapUsed.value, id: player.registrationId, name: displayName(player), tee: player.tee };
    const verifiedId = data.verified.get(player.registrationId);
    const verified = verifiedId ? data.entryById.get(verifiedId) : undefined;
    const pick = (state: LiveState, card: { pickups: boolean[]; strokes: (number | null)[] } | undefined): LiveInput => ({
      ...base,
      pickups: card ? Array.from({ length: HOLES }, (_, i) => Boolean(card.pickups[i])) : [],
      state,
      strokes: Array.from({ length: HOLES }, (_, i) => card?.strokes[i] ?? null),
    });
    if (verified) return pick("verified", verified);
    const working = cards.get(player.registrationId);
    const latest = data.latestEntry.get(player.registrationId);
    if (working && !working.submittedEntryId && holesFilled(working)) return pick("playing", working);
    if (latest) return pick("submitted", latest);
    if (working && holesFilled(working)) return pick("playing", working);
    return pick("not_started", undefined);
  });
}
