import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Leaderboard } from "@/lib/scoring/engine";
import { type MeritBasis, type MeritEvent, type MeritSettings, defaultMeritSettings } from "@/lib/scoring/merit";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

// Reads what the Order of Merit needs: the club's points rules, and per published competition its
// latest leaderboard snapshot with the member behind each row. Read with the staff client, or the
// service-role client after an app-level check (members only see the standings once staff open them).

type Client = Pick<SupabaseClient, "from">;

export type MeritSettingsState = MeritSettings & { available: boolean; saved: boolean };

export type MeritMember = { fullName: string; id: string; memberCode: string | null; nickname: string | null; userId: string | null };

export type MeritSeason = {
  /** The database has the Order of Merit migration (weights and rules can be saved). */
  available: boolean;
  events: (MeritEvent & { competitionId: string })[];
  members: Map<string, MeritMember>;
  /** Years (AD) with a published competition, newest first. */
  years: number[];
};

type SettingsRow = { basis: string; best_of: number; members_visible: boolean; participation_points: number; points: number[] };

export async function loadMeritSettings(client: Client, clubId: string): Promise<MeritSettingsState> {
  const { data, error } = await client
    .from("club_merit_settings")
    .select("points, participation_points, best_of, basis, members_visible")
    .eq("club_id", clubId)
    .maybeSingle();
  if (error) {
    const outdated = classifyDbError(error) === "schema-outdated";
    if (!outdated) logDbError("merit.settings", error);
    return { ...defaultMeritSettings, available: !outdated, saved: false };
  }
  const row = data as SettingsRow | null;
  if (!row) return { ...defaultMeritSettings, available: true, saved: false };
  return {
    available: true,
    basis: (row.basis === "flight" ? "flight" : "overall") as MeritBasis,
    bestOf: Number(row.best_of ?? 0),
    membersVisible: Boolean(row.members_visible),
    participationPoints: Number(row.participation_points ?? 0),
    points: (row.points ?? []).map(Number),
    saved: true,
  };
}

type CompetitionRow = {
  events: { archived_at: string | null; event_date: string; id: string; name: string } | null;
  id: string;
  merit_weight?: number | string | null;
};

type SnapshotRow = { competition_id: string; rows: Leaderboard | null; version: number };

function chunks<T>(items: T[], size = 150) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Published competitions of one year (AD) with their results. Never throws. */
export async function loadMeritSeason(client: Client, clubId: string, year: number): Promise<MeritSeason> {
  const empty: MeritSeason = { available: true, events: [], members: new Map(), years: [] };
  const select = (columns: string) =>
    client.from("competitions").select(columns).eq("club_id", clubId).eq("status", "published").limit(1000);

  let available = true;
  let result = await select("id, merit_weight, events!inner(id, name, event_date, archived_at)");
  if (result.error && classifyDbError(result.error) === "schema-outdated") {
    available = false;
    result = await select("id, events!inner(id, name, event_date, archived_at)");
  }
  if (result.error) {
    logDbError("merit.competitions", result.error);
    return { ...empty, available };
  }
  const competitions = ((result.data ?? []) as unknown as CompetitionRow[]).filter((row) => row.events && !row.events.archived_at);
  const years = [...new Set(competitions.map((row) => Number(row.events!.event_date.slice(0, 4))))].sort((a, b) => b - a);
  const inYear = competitions.filter((row) => row.events!.event_date.startsWith(`${year}-`));
  if (!inYear.length) return { ...empty, available, years };

  const latest = new Map<string, Leaderboard>();
  for (const ids of chunks(inYear.map((row) => row.id), 50)) {
    const { data, error } = await client
      .from("leaderboard_snapshots")
      .select("competition_id, version, rows")
      .in("competition_id", ids)
      .order("version", { ascending: false })
      .limit(5000);
    if (error) logDbError("merit.snapshots", error);
    for (const row of (data ?? []) as SnapshotRow[]) {
      if (!latest.has(row.competition_id) && row.rows?.overall) latest.set(row.competition_id, row.rows);
    }
  }

  const registrationIds = [...new Set([...latest.values()].flatMap((board) => board.overall.map((row) => row.id)))];
  const memberByRegistration = new Map<string, string | null>();
  for (const ids of chunks(registrationIds)) {
    const { data, error } = await client.from("event_registrations").select("id, member_id").eq("club_id", clubId).in("id", ids);
    if (error) logDbError("merit.registrations", error);
    for (const row of (data ?? []) as { id: string; member_id: string | null }[]) memberByRegistration.set(row.id, row.member_id);
  }

  const memberIds = [...new Set([...memberByRegistration.values()].filter((id): id is string => Boolean(id)))];
  const members = new Map<string, MeritMember>();
  for (const ids of chunks(memberIds)) {
    const { data, error } = await client.from("members").select("id, full_name, nickname, member_code, user_id").eq("club_id", clubId).in("id", ids);
    if (error) logDbError("merit.members", error);
    for (const row of (data ?? []) as { full_name: string; id: string; member_code: string | null; nickname: string | null; user_id: string | null }[]) {
      members.set(row.id, { fullName: row.full_name, id: row.id, memberCode: row.member_code, nickname: row.nickname, userId: row.user_id });
    }
  }

  const events = inYear
    .filter((row) => latest.has(row.id))
    .map((row) => ({
      competitionId: row.id,
      date: row.events!.event_date,
      id: row.events!.id,
      name: row.events!.name,
      results: latest.get(row.id)!.overall.map((result) => ({
        flight: result.flight ?? "",
        flightRank: result.flightRank ?? null,
        memberId: memberByRegistration.get(result.id) ?? null,
        rank: result.rank ?? null,
      })),
      weight: row.merit_weight === undefined || row.merit_weight === null ? 1 : Number(row.merit_weight),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return { available, events, members, years };
}
