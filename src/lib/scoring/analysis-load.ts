import "server-only";

import { isPairable } from "@/lib/events/pairing";
import type { AnalysisCard, MemberRound } from "@/lib/scoring/analysis";
import { type CompetitionRules, parseRules } from "@/lib/scoring/engine";
import { type CourseTeeRow, playerTeeFor } from "@/lib/scoring/tees";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";
import { logDbError } from "@/lib/supabase/errors";

// Confirmed cards for the pages that have no staff session: the public hole statistics, one entrant's
// round and one member's rounds. They read with the service role, in one query each, and hand out
// cards without names; the page decides who may look. Staff pages use loadScoringData.

const TEE = "golf_course_tees(id, name, course_id, course_rating, slope_rating, par, stroke_index)";
const CARD = "score_entries(strokes, pickups)";
const FIELD = `status, rules, player_scoring, live_board_hidden, events!inner(course_id, entry_divisions, event_registrations(id, status, division, ${TEE})), verified_scores(event_registration_id, ${CARD})`;

type CardRow = { pickups: boolean[]; strokes: (number | null)[] };
type FieldRow = {
  events: {
    course_id: string | null;
    entry_divisions: string[] | null;
    event_registrations: { division: string | null; golf_course_tees: CourseTeeRow | null; id: string; status: string }[];
  };
  live_board_hidden: boolean;
  player_scoring: boolean;
  rules: unknown;
  status: string;
  verified_scores: { event_registration_id: string; score_entries: CardRow }[];
};

export type AnalysisField = {
  cards: AnalysisCard[];
  divisions: string[];
  /** Staff keep the standings to themselves until the result is announced (as on the live board). */
  hidden: boolean;
  /** Everybody who plays, with or without a confirmed card. */
  players: number;
  rules: CompetitionRules;
};

function toField({ events, live_board_hidden, player_scoring, rules: stored, status, verified_scores }: FieldRow): AnalysisField {
  const rules = parseRules(stored);
  const confirmed = new Map(verified_scores.map((row) => [row.event_registration_id, row.score_entries]));
  const playing = events.event_registrations.filter((player) => isPairable(player.status));
  return {
    cards: playing.flatMap(({ division, golf_course_tees, id }) => {
      const card = confirmed.get(id);
      return card ? [{ ...card, division, id, tee: playerTeeFor(rules, golf_course_tees, events.course_id) }] : [];
    }),
    divisions: events.entry_divisions ?? [],
    hidden: status !== "published" && player_scoring && live_board_hidden,
    players: playing.length,
    rules,
  };
}

/** All confirmed cards of one event; null when it has no competition. The page checks that the event is public. */
export async function loadEventField(eventId: string): Promise<AnalysisField | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !hasSupabasePublicConfig() || !process.env.SUPABASE_SECRET_KEY) return null;
  const { data, error } = await createAdminClient().from("competitions").select(FIELD).eq("event_id", eventId).maybeSingle();
  if (error) logDbError("analysis.event", error);
  return data ? toField(data as unknown as FieldRow) : null;
}

/** The confirmed cards this player's own is compared with, theirs included; null until it is confirmed. */
export async function loadPlayerField(registrationId: string): Promise<AnalysisField | null> {
  const { data, error } = await createAdminClient()
    .from("verified_scores")
    .select(`competitions!inner(${FIELD})`)
    .eq("event_registration_id", registrationId)
    .maybeSingle();
  if (error) logDbError("analysis.player", error);
  return data ? toField((data as unknown as { competitions: FieldRow }).competitions) : null;
}

/** Every confirmed round of one member. */
export async function loadMemberRounds(memberId: string): Promise<MemberRound[]> {
  const { data, error } = await createAdminClient()
    .from("verified_scores")
    .select(`${CARD}, competitions!inner(rules, events!inner(name, event_date, course_id)), event_registrations!inner(member_id, ${TEE})`)
    .eq("event_registrations.member_id", memberId)
    .limit(200);
  if (error) logDbError("analysis.member", error);
  type Row = {
    competitions: { events: { course_id: string | null; event_date: string; name: string }; rules: unknown };
    event_registrations: { golf_course_tees: CourseTeeRow | null };
    score_entries: CardRow;
  };
  return ((data ?? []) as unknown as Row[]).map(({ competitions: { events: event, rules: stored }, event_registrations: { golf_course_tees }, score_entries }) => {
    const rules = parseRules(stored);
    return { card: { ...score_entries, tee: playerTeeFor(rules, golf_course_tees, event.course_id) }, date: event.event_date, name: event.name, rules };
  });
}
