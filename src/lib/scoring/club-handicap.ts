import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { selectWithOptional } from "@/lib/events/db";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { HOLES, parseRules } from "./engine";
import {
  type ClubHandicap,
  type HandicapPolicy,
  type HandicapRound,
  computeClubHandicap,
  defaultHandicapPolicy,
  normalizePcc,
  policyFromSettings,
} from "./handicap";
import { type CourseTeeRow, playerTeeFor } from "./tees";

// Loads the verified rounds behind แต้มต่อชมรม and computes it per member. Other tracks can call
// `loadClubHandicaps` (e.g. a member profile or the points page) with any Supabase client whose
// RLS lets it read the club's verified scores (staff client, or the service-role client after an
// app-level check).
//
// Each round uses the tee the player played (their own tee when staff set one, else the
// competition's tee) and the competition's PCC. The club's rules (exceptional score reduction,
// caps) come from club_handicap_settings; a database without that table uses the WHS defaults.

// Server and service-role clients have different generic parameters; only these calls are used.
type Client = Pick<SupabaseClient, "from">;

type Row = {
  competitions: { pcc?: number | null; rules: unknown; events: { course_id?: string | null; event_date: string } | null } | null;
  event_registrations: { golf_course_tees?: CourseTeeRow | null; member_id: string | null } | null;
  id: string;
  score_entries: { pickups: boolean[] | null; strokes: (number | null)[] } | null;
};

export type MemberHandicapInput = {
  id: string;
  /** members.handicap: the handicap the club entered by hand; used until 3 rated rounds exist. */
  manual: number | null;
};

/** The club's handicap rules (WHS defaults when not set or the table is missing). Never throws. */
export async function loadHandicapPolicy(supabase: Client, clubId: string): Promise<HandicapPolicy & { saved: boolean; available: boolean }> {
  const { data, error } = await supabase
    .from("club_handicap_settings")
    .select("esr_enabled, caps_enabled, soft_cap, hard_cap")
    .eq("club_id", clubId)
    .maybeSingle();
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("club handicap settings", error);
    return { ...defaultHandicapPolicy, available: classifyDbError(error) !== "schema-outdated", saved: false };
  }
  return { ...policyFromSettings(data), available: true, saved: Boolean(data) };
}

const roundColumns =
  "id, score_entries(strokes, pickups), competitions(rules, pcc, events(event_date, course_id)), event_registrations!inner(member_id, golf_course_tees(id, name, course_id, course_rating, slope_rating, par, stroke_index))";
const roundColumnsBeforeRound3 = "id, score_entries(strokes, pickups), competitions(rules, events(event_date)), event_registrations!inner(member_id)";

/**
 * Club handicap per member id. `before` ("2026-11-23") leaves out rounds played on or after that
 * date, so a competition uses the handicap players brought to it. Members without rated rounds get
 * `{ index: null, rounds: 0 }`. Never throws: a failed query is logged and treated as no rounds.
 */
export async function loadClubHandicaps(
  supabase: Client,
  clubId: string,
  members: MemberHandicapInput[],
  options: { before?: string | null; policy?: HandicapPolicy } = {},
): Promise<Map<string, ClubHandicap>> {
  const result = new Map<string, ClubHandicap>();
  const ids = [...new Set(members.map((member) => member.id).filter(Boolean))];
  if (!ids.length) return result;

  const policyPromise = options.policy ? Promise.resolve(options.policy) : loadHandicapPolicy(supabase, clubId);
  const rows: Row[] = [];
  // Chunk the member filter to keep URLs short.
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const { data, error } = await selectWithOptional<Row[]>(
      (columns) =>
        supabase
          .from("verified_scores")
          .select(columns)
          .eq("club_id", clubId)
          .in("event_registrations.member_id", chunk)
          .limit(5000),
      roundColumns,
      roundColumnsBeforeRound3,
      "club handicap rounds",
    );
    if (error) break;
    rows.push(...((data ?? []) as Row[]));
  }

  const roundsByMember = new Map<string, HandicapRound[]>();
  for (const row of rows) {
    const memberId = row.event_registrations?.member_id;
    const date = row.competitions?.events?.event_date;
    if (!memberId || !date || !row.score_entries || !row.competitions) continue;
    if (options.before && date >= options.before) continue;
    const rules = parseRules(row.competitions.rules);
    const tee = playerTeeFor(rules, row.event_registrations?.golf_course_tees, row.competitions.events?.course_id);
    roundsByMember.set(memberId, [
      ...(roundsByMember.get(memberId) ?? []),
      {
        courseRating: tee ? tee.courseRating : rules.courseRating,
        date,
        id: row.id,
        pars: tee ? tee.pars : rules.pars,
        pcc: normalizePcc(row.competitions.pcc),
        pickups: Array.from({ length: HOLES }, (_, i) => Boolean(row.score_entries?.pickups?.[i])),
        slopeRating: tee ? tee.slopeRating : rules.slopeRating,
        strokeIndex: tee ? tee.strokeIndex : rules.strokeIndex,
        strokes: Array.from({ length: HOLES }, (_, i) => row.score_entries?.strokes[i] ?? null),
        teeName: tee ? tee.name : rules.teeName,
      },
    ]);
  }

  const policy = await policyPromise;
  for (const member of members) {
    result.set(member.id, computeClubHandicap(roundsByMember.get(member.id) ?? [], { initialIndex: member.manual, policy }));
  }
  return result;
}
