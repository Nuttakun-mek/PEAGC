import "server-only";

import type { AdminEvent } from "@/lib/events/admin-event";
import { rankedOn, sameResults } from "@/lib/events/results-format";
import { type CardState, type ResultsState, type SavedSelection, type SelectionCandidate, buildSelection, isSelectionResult } from "@/lib/events/selection";
import { isPairable } from "@/lib/events/pairing";
import { loadScoringData, verifiedPlayerInputs } from "@/lib/scoring/data";
import { type Leaderboard, computeLeaderboard } from "@/lib/scoring/engine";
import { logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;
type Person = { guest_name: string | null; members: { full_name: string; nickname: string | null } | null };
type AbsentRow = Person & { division: string | null; event_pairing_groups: { group_no: number } | null; id: string; member_id: string | null };
type SavedRow = {
  decided_at: string;
  event_registrations: Person & { status: string };
  note: string | null;
  position: number | null;
  registration_id: string;
  result: string;
};

const withNickname = (name: string, nickname: string | null | undefined) => (nickname ? `${name} (${nickname})` : name);
const nameOf = (person: Person) => withNickname(person.members?.full_name ?? person.guest_name ?? "ผู้เล่น", person.members?.nickname);
const nothing = { data: null, error: null };

/**
 * The end of one event, read with the staff member's own client: the ranking from the confirmed
 * cards, everybody per division with the suggestion, and what was saved before. The page shows it and
 * the save action numbers the lists with it, so both work from the same ranking.
 */
export async function loadSelection(client: Client, clubId: string, event: Pick<AdminEvent, "competition" | "divisions" | "id" | "selectionEnabled" | "selectionSlots">) {
  const [scoring, absent, selections, snapshot] = await Promise.all([
    loadScoringData(client, clubId, event.id),
    event.selectionEnabled
      ? client
          .from("event_registrations")
          .select("id, member_id, guest_name, division, members(full_name, nickname), event_pairing_groups(group_no)")
          .eq("event_id", event.id)
          .eq("status", "no_show")
      : nothing,
    event.selectionEnabled
      ? client
          .from("event_selections")
          .select("registration_id, result, note, position, decided_at, event_registrations(status, guest_name, members(full_name, nickname))")
          .eq("event_id", event.id)
      : nothing,
    event.competition?.status === "published"
      ? client.from("leaderboard_snapshots").select("rows").eq("competition_id", event.competition.id).order("version", { ascending: false }).limit(1).maybeSingle()
      : nothing,
  ]);
  for (const result of [absent, selections, snapshot]) if (result.error) logDbError("selection.load", result.error);

  const { rules } = scoring;
  const board: Leaderboard = rules ? computeLeaderboard(rules, verifiedPlayerInputs(scoring)) : { flights: [], overall: [] };
  const resultOf = new Map(board.overall.map((row) => [row.id, row]));
  const cardOf = (id: string): CardState => {
    if (scoring.verified.has(id)) return resultOf.get(id)?.rank ? "ranked" : "incomplete";
    return scoring.latestEntry.has(id) ? "waiting" : "none";
  };

  const candidates: SelectionCandidate[] = [
    ...scoring.players.map((player) => {
      const result = resultOf.get(player.registrationId);
      return {
        card: cardOf(player.registrationId),
        division: player.division,
        groupNo: player.groupNo,
        id: player.registrationId,
        isMember: Boolean(player.memberId),
        name: withNickname(player.name, player.nickname),
        overallRank: result?.rank ?? null,
        score: rules && result?.rank ? String(rankedOn[rules.format].of(result)) : null,
      };
    }),
    // Somebody who did not come has no card, but the committee may choose them all the same.
    ...((absent.data ?? []) as unknown as AbsentRow[]).map((row) => ({
      card: "absent" as const,
      division: row.division,
      groupNo: row.event_pairing_groups?.group_no ?? null,
      id: row.id,
      isMember: Boolean(row.member_id),
      name: nameOf(row),
      overallRank: null,
      score: null,
    })),
  ];

  const savedRows = (selections.data ?? []) as unknown as SavedRow[];
  const saved = new Map<string, SavedSelection>();
  for (const { note, position, registration_id: id, result } of savedRows) if (isSelectionResult(result)) saved.set(id, { note, position, result });

  // The announced leaderboard is a copy: a card confirmed or corrected later is not in it.
  let results: ResultsState = "unpublished";
  if (event.competition?.status === "published") {
    const announced = snapshot.data?.rows as Leaderboard | undefined;
    results = announced?.overall && !sameResults(announced, board) ? "outdated" : "published";
  }

  return {
    board,
    divisions: buildSelection(candidates, event.divisions, event.selectionSlots),
    failed: Boolean(absent.error || selections.error),
    /** When a choice was last saved. */
    lastDecidedAt: savedRows.map((row) => row.decided_at).sort().at(-1) ?? null,
    results,
    saved,
    scoring,
    /** Chosen before, but no longer in the event. */
    withdrawn: savedRows.filter((row) => !isPairable(row.event_registrations.status) && row.event_registrations.status !== "no_show").map((row) => nameOf(row.event_registrations)),
  };
}

export type SelectionData = Awaited<ReturnType<typeof loadSelection>>;
