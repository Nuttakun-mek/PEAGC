import "server-only";

import { selectWithOptional } from "@/lib/events/db";
import { isPairable } from "@/lib/events/pairing";
import { loadClubHandicaps, loadHandicapPolicy } from "@/lib/scoring/club-handicap";
import { type CompetitionRules, type PlayerInput, type PlayerTee, HOLES, parseRules } from "@/lib/scoring/engine";
import { type ClubHandicap, type HandicapChoice, chooseHandicap, normalizePcc } from "@/lib/scoring/handicap";
import { type CourseTeeRow, playerTeeFor } from "@/lib/scoring/tees";
import { logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export const scoringRoles = ["platform_owner", "club_admin", "committee", "tournament_director", "scoring_officer"];

export type CompetitionRow = {
  event_id: string;
  id: string;
  /** Staff keep the standings to themselves until the result is announced. */
  live_board_hidden?: boolean;
  name: string;
  /** Playing conditions calculation (missing before the round-3 migration). */
  pcc?: number | null;
  /** "ให้ก๊วนกรอกสกอร์เอง" */
  player_scoring?: boolean;
  published_at: string | null;
  published_version: number | null;
  rule_version: number;
  rules: unknown;
  /** Who types the scores (see ScorerMode). */
  scorer_mode?: string;
  status: string;
};

export type ScoringPlayer = {
  /** แต้มต่อชมรม from rounds before this event (null until 3 rated rounds) and its round count. */
  clubHandicap: number | null;
  /** Full club handicap result (caps, low index, differentials) for the detail view. */
  clubDetail: ClubHandicap | null;
  clubRounds: number;
  /** event_registrations.course_tee_id as stored (null = default tee). */
  courseTeeId: string | null;
  /** The division the player entered in (ชาย / หญิง ...), null when the event has none. */
  division: string | null;
  groupId: string | null;
  groupNo: number | null;
  groupStartHole: number | null;
  /**
   * members.handicap as entered by the club (fallback for the club handicap); for an entrant
   * without a member account, the handicap they gave on the entry form.
   */
  handicap: number | null;
  /** The handicap this competition uses for the player, per rules.handicapSource. */
  handicapUsed: HandicapChoice;
  memberId: string | null;
  memberCode: string | null;
  name: string;
  nickname: string | null;
  officialHandicap: number | null;
  registrationId: string;
  /** The player's own tee when it applies to this competition; null = the competition's tee. */
  tee: PlayerTee | null;
  /** members.title_prefix (นาย / นาง / นางสาว ...), for the "ladies' tee" shortcut. */
  titlePrefix: string | null;
};

export type ScoreEntryRow = {
  created_at: string;
  event_registration_id: string;
  id: string;
  note: string | null;
  ocr_job_id: string | null;
  pickups: boolean[];
  source: string;
  strokes: (number | null)[];
};

export type EntryConfirmations = { marker: boolean; player: boolean };

/** Every card of a competition (newest first), who confirmed it and which ones count. */
async function loadCards(supabase: Client, competitionId: string) {
  const [entryResult, verifiedResult, confirmationResult] = await Promise.all([
    supabase
      .from("score_entries")
      .select("id, event_registration_id, source, ocr_job_id, strokes, pickups, note, created_at")
      .eq("competition_id", competitionId)
      .order("created_at", { ascending: false })
      .limit(5000),
    supabase.from("verified_scores").select("event_registration_id, score_entry_id").eq("competition_id", competitionId),
    supabase.from("score_entry_confirmations").select("score_entry_id, role").eq("competition_id", competitionId).limit(5000),
  ]);
  if (confirmationResult.error) logDbError("scoring.confirmations", confirmationResult.error);
  const confirmations = new Map<string, EntryConfirmations>();
  for (const row of (confirmationResult.data ?? []) as { role: string; score_entry_id: string }[]) {
    const current = confirmations.get(row.score_entry_id) ?? { marker: false, player: false };
    if (row.role === "player") current.player = true;
    if (row.role === "marker") current.marker = true;
    confirmations.set(row.score_entry_id, current);
  }
  return {
    confirmations,
    confirmationsAvailable: !confirmationResult.error,
    entries: (entryResult.data ?? []) as ScoreEntryRow[],
    verified: new Map(((verifiedResult.data ?? []) as { event_registration_id: string; score_entry_id: string }[]).map((row) => [row.event_registration_id, row.score_entry_id])),
  };
}

export async function loadScoringData(supabase: Client, clubId: string, eventId: string) {
  const [eventResult, competitionResult, registrationResult, policy] = await Promise.all([
    selectWithOptional<{
      course_id?: string | null;
      course_tee_id?: string | null;
      entry_divisions?: string[] | null;
      event_date: string;
      id: string;
      name: string;
      status: string;
      venue: string | null;
    }>(
      (columns) => supabase.from("events").select(columns).eq("club_id", clubId).eq("id", eventId).maybeSingle(),
      "id, name, event_date, venue, status, course_tee_id, course_id, entry_divisions",
      "id, name, event_date, venue, status",
      "scoring.event",
    ),
    selectWithOptional<CompetitionRow>(
      (columns) => supabase.from("competitions").select(columns).eq("club_id", clubId).eq("event_id", eventId).maybeSingle(),
      "id, event_id, name, rules, rule_version, status, published_version, published_at, pcc, player_scoring, live_board_hidden, scorer_mode",
      "id, event_id, name, rules, rule_version, status, published_version, published_at",
      "scoring.competition",
    ),
    selectWithOptional<unknown[]>(
      (columns) =>
        supabase
          .from("event_registrations")
          .select(columns)
          .eq("club_id", clubId)
          .eq("event_id", eventId)
          .order("created_at")
          .limit(1000),
      "id, status, member_id, guest_name, pairing_group_id, division, declared_handicap, course_tee_id, golf_course_tees(id, name, course_id, course_rating, slope_rating, par, stroke_index), event_pairing_groups(group_no, start_hole), members(full_name, nickname, member_code, handicap, official_handicap_index, title_prefix)",
      "id, status, member_id, guest_name, event_pairing_groups(group_no, start_hole), members(full_name, nickname, member_code, handicap, official_handicap_index)",
      "scoring.registrations",
    ),
    loadHandicapPolicy(supabase, clubId),
  ]);
  const event = eventResult.data;
  const competition = competitionResult.data;

  type RegRow = {
    course_tee_id?: string | null;
    declared_handicap?: number | string | null;
    division?: string | null;
    event_pairing_groups: { group_no: number; start_hole: number | null } | null;
    golf_course_tees?: CourseTeeRow | null;
    guest_name: string | null;
    id: string;
    member_id: string | null;
    members: {
      full_name: string;
      handicap: number | null;
      member_code: string | null;
      nickname: string | null;
      official_handicap_index?: number | null;
      title_prefix?: string | null;
    } | null;
    pairing_group_id?: string | null;
    status: string;
  };

  const parsed = competition ? parseRules(competition.rules) : null;
  // The event owns the list of divisions: renaming or adding one there reaches the ranking at once.
  const rules: CompetitionRules | null =
    parsed && parsed.flightBy === "division" && event?.entry_divisions?.length ? { ...parsed, divisions: event.entry_divisions } : parsed;
  const seated = ((registrationResult.data ?? []) as unknown as RegRow[]).filter((row) => isPairable(row.status));

  const [handicaps, cards] = await Promise.all([
    // Club handicap counts only rounds before this event's date.
    loadClubHandicaps(
      supabase,
      clubId,
      seated.flatMap((row) => (row.member_id ? [{ id: row.member_id, manual: row.members?.handicap ?? null }] : [])),
      { before: event?.event_date ?? null, policy },
    ),
    competition ? loadCards(supabase, competition.id) : null,
  ]);

  const players: ScoringPlayer[] = seated
    .map((row) => {
      const club = row.member_id ? handicaps.get(row.member_id) : undefined;
      const official = row.members?.official_handicap_index ?? null;
      const declared = row.declared_handicap === null || row.declared_handicap === undefined ? null : Number(row.declared_handicap);
      const manual = row.members?.handicap ?? declared;
      return {
        clubDetail: club ?? null,
        clubHandicap: club?.index ?? null,
        clubRounds: club?.rounds ?? 0,
        courseTeeId: row.course_tee_id ?? null,
        division: row.division ?? null,
        groupId: row.pairing_group_id ?? null,
        groupNo: row.event_pairing_groups?.group_no ?? null,
        groupStartHole: row.event_pairing_groups?.start_hole ?? null,
        handicap: manual,
        handicapUsed: chooseHandicap(rules?.handicapSource ?? "club", { club: club?.index ?? null, manual, official }),
        memberCode: row.members?.member_code ?? null,
        memberId: row.member_id,
        name: row.members?.full_name ?? row.guest_name ?? "ผู้เล่น",
        nickname: row.members?.nickname ?? null,
        officialHandicap: official,
        registrationId: row.id,
        tee: playerTeeFor(rules, row.golf_course_tees, event?.course_id),
        titlePrefix: row.members?.title_prefix ?? null,
      };
    })
    .sort((a, b) => (a.groupNo ?? 999) - (b.groupNo ?? 999) || a.name.localeCompare(b.name, "th"));

  const entries = cards?.entries ?? [];
  const verified = cards?.verified ?? new Map<string, string>();
  const confirmations = cards?.confirmations ?? new Map<string, EntryConfirmations>();
  const confirmationsAvailable = cards?.confirmationsAvailable ?? false;

  const latestEntry = new Map<string, ScoreEntryRow>();
  const entryById = new Map<string, ScoreEntryRow>();
  for (const entry of entries) {
    entryById.set(entry.id, entry);
    if (!latestEntry.has(entry.event_registration_id)) latestEntry.set(entry.event_registration_id, entry);
  }

  return {
    competition: competition as CompetitionRow | null,
    confirmations,
    /** The database has the round-3 columns (PCC, player tees). */
    golfRound3: !competitionResult.outdated && !registrationResult.outdated,
    confirmationsAvailable,
    entryById,
    entryCount: (registrationId: string) => entries.filter((e) => e.event_registration_id === registrationId).length,
    event,
    latestEntry,
    /** Playing conditions of this round (-1 .. +3), 0 when unset. */
    pcc: normalizePcc(competition?.pcc),
    players,
    policy,
    rules,
    /** The database is behind this code (new columns missing): show the outdated banner. */
    schemaOutdated:
      eventResult.outdated ||
      competitionResult.outdated ||
      registrationResult.outdated ||
      (Boolean(competition) && !confirmationsAvailable),
    verified,
  };
}

export type ScoringData = Awaited<ReturnType<typeof loadScoringData>>;

/** "สมชาย ใจดี (ชาย)": how staff see a player. */
export function staffPlayerName(player: Pick<ScoringPlayer, "name" | "nickname">) {
  return player.nickname ? `${player.name} (${player.nickname})` : player.name;
}

/** Engine input built from verified cards only - unverified entries never reach a leaderboard. */
export function verifiedPlayerInputs(data: ScoringData): PlayerInput[] {
  return data.players.flatMap((player) => {
    const entryId = data.verified.get(player.registrationId);
    const entry = entryId ? data.entryById.get(entryId) : undefined;
    if (!entry) return [];
    return [{
      division: player.division,
      handicapIndex: player.handicapUsed.value,
      id: player.registrationId,
      name: staffPlayerName(player),
      pickups: entry.pickups,
      strokes: Array.from({ length: HOLES }, (_, i) => entry.strokes[i] ?? null),
      tee: player.tee,
    }];
  });
}

/** Parse 18 typed cells: number 1-20, "X"/"NR"/"PU" = pickup, blank = not entered. */
export function parseCardInputs(values: string[]) {
  const strokes: (number | null)[] = [];
  const pickups: boolean[] = [];
  let invalid = false;
  for (let i = 0; i < HOLES; i += 1) {
    const raw = (values[i] ?? "").trim().toLowerCase();
    if (!raw) {
      strokes.push(null);
      pickups.push(false);
    } else if (["x", "nr", "pu", "-"].includes(raw)) {
      strokes.push(null);
      pickups.push(true);
    } else {
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 1 || value > 20) invalid = true;
      strokes.push(Number.isInteger(value) ? value : null);
      pickups.push(false);
    }
  }
  return { invalid, pickups, strokes };
}
