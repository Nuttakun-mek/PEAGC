import "server-only";

import type { LiveScorerPlayer } from "@/components/live-scorer";
import { isPairable } from "@/lib/events/pairing";
import { PUBLIC_COMPETITION_STATUSES, PUBLIC_EVENT_STATUSES } from "@/lib/events/public";
import { bangkokToday } from "@/lib/membership/lifecycle";
import { loadClubHandicaps } from "@/lib/scoring/club-handicap";
import { type CompetitionRules, parseRules, playingHandicapFor, rulesForTee, strokesReceived } from "@/lib/scoring/engine";
import { type GroupCard, type GroupNow, type ScorerRule, cardsToType, groupCard, parseScorerMode, phoneCanSign } from "@/lib/scoring/group-card";
import { chooseHandicap } from "@/lib/scoring/handicap";
import { linkWorks } from "@/lib/scoring/link-readiness";
import { type LiveMetric, liveMetric } from "@/lib/scoring/live";
import { type CourseTeeRow, playerTeeFor } from "@/lib/scoring/tees";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

// One pairing group for the people in it: its score page (opened by the group's link, no sign-in),
// the signed-in score page and the entrant's own page. All read with the service role, after the
// link or the database said which players the visitor may see. Phone numbers stay here: a page only
// learns whether there is one.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cardColumns =
  "id, status, live_score_cards(strokes, pickups, submitted_entry_id, updated_at), score_entries(id, strokes, pickups, created_at, score_entry_confirmations(role)), verified_scores(score_entry_id)";
const playerColumns = `${cardColumns}, guest_name, member_id, declared_handicap, members(full_name, nickname, phone, handicap, official_handicap_index), event_entries(phone), golf_course_tees(id, name, course_id, course_rating, slope_rating, par, stroke_index, yards)`;
const eventColumns =
  "id, club_id, name, status, archived_at, event_date, course_id, golf_course_tees(id, yards), competitions(rules, status, scorer_mode, player_scoring, live_board_hidden)";

type Holes = { pickups: boolean[]; strokes: (number | null)[] };

type CardRow = {
  id: string;
  live_score_cards: (Holes & { submitted_entry_id: string | null; updated_at: string }) | null;
  score_entries: (Holes & { created_at: string; id: string; score_entry_confirmations: { role: string }[] })[];
  status: string;
  verified_scores: { score_entry_id: string }[];
};

type PlayerRow = CardRow & {
  declared_handicap: number | string | null;
  event_entries: { phone: string | null } | null;
  golf_course_tees: (CourseTeeRow & { yards: number[] | null }) | null;
  guest_name: string | null;
  member_id: string | null;
  members: { full_name: string; handicap: number | null; nickname: string | null; official_handicap_index: number | null; phone: string | null } | null;
};

type EventRow = {
  archived_at: string | null;
  club_id: string;
  competitions: { live_board_hidden: boolean; player_scoring: boolean; rules: unknown; scorer_mode: string; status: string } | null;
  course_id: string | null;
  event_date: string;
  golf_course_tees: { id: string; yards: number[] | null } | null;
  id: string;
  name: string;
  status: string;
};

/** Newest first, the way the database picks "the latest card". */
function toGroupCard(row: CardRow): GroupCard {
  const entries = [...row.score_entries].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const latest = entries[0];
  const signed = (role: string) => Boolean(latest?.score_entry_confirmations.some((item) => item.role === role));
  const working = row.live_score_cards;
  return groupCard({
    confirmations: { marker: signed("marker"), player: signed("player") },
    latest,
    registrationId: row.id,
    verified: entries.find((entry) => entry.id === row.verified_scores[0]?.score_entry_id),
    working: working ? { ...working, submittedEntryId: working.submitted_entry_id, updatedAt: working.updated_at } : undefined,
  });
}

/** The name as the group knows it: "สมศักดิ์ ตีไกล (ต้อม)". */
function groupName(row: { guest_name: string | null; members: { full_name: string; nickname: string | null } | null }) {
  const name = row.members?.full_name ?? row.guest_name ?? "ผู้เล่น";
  return row.members?.nickname ? `${name} (${row.members.nickname})` : name;
}

/** The players as the score page shows them; the club handicap is read only where it counts. */
async function toScorerPlayers(event: EventRow, rows: PlayerRow[], rules: CompetitionRules, metric: LiveMetric, me: string | null): Promise<LiveScorerPlayer[]> {
  const members = rows.flatMap((row) => (row.member_id ? [{ id: row.member_id, manual: row.members?.handicap ?? null }] : []));
  const club =
    metric !== "to_par" && rules.handicapSource === "club" ? await loadClubHandicaps(createAdminClient(), event.club_id, members, { before: event.event_date }) : null;

  return rows
    .map((row) => {
      const card = toGroupCard(row);
      const tee = playerTeeFor(rules, row.golf_course_tees, event.course_id);
      const own = rulesForTee(rules, tee);
      const declared = row.declared_handicap === null ? null : Number(row.declared_handicap);
      const handicap = chooseHandicap(rules.handicapSource, {
        club: (row.member_id && club?.get(row.member_id)?.index) || null,
        manual: row.members?.handicap ?? declared,
        official: row.members?.official_handicap_index ?? null,
      }).value;
      const mainTee = event.golf_course_tees?.id === rules.courseTeeId ? event.golf_course_tees : null;
      return {
        card: { entryId: card.entryId, handedIn: card.handedIn, markerConfirmed: card.markerConfirmed, playerConfirmed: card.playerConfirmed },
        guest: !row.member_id,
        hasPhone: phoneCanSign([row.event_entries?.phone, row.members?.phone]),
        isMe: row.id === me,
        locked: card.verified,
        name: groupName(row),
        pars: own.pars,
        pickups: card.pickups,
        received: strokesReceived(playingHandicapFor(own, handicap), own.strokeIndex),
        registrationId: row.id,
        strokeIndex: own.strokeIndex,
        strokes: card.strokes,
        yards: (tee ? row.golf_course_tees : mainTee)?.yards ?? null,
      };
    })
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name, "th"));
}

/** Where the standings can be watched; null while staff keep them to themselves. */
function boardHref(event: EventRow) {
  const competition = event.competitions;
  const shown =
    !event.archived_at &&
    PUBLIC_EVENT_STATUSES.includes(event.status) &&
    competition &&
    PUBLIC_COMPETITION_STATUSES.includes(competition.status) &&
    !(competition.status === "scoring" && competition.live_board_hidden);
  return shown ? `/events/${event.id}/leaderboard` : null;
}

// ---------- the group's link ----------

type OpenRow = { scorer: string | null; scorer_mode: string; state: "closed" | "early" | "off" | "ok" };
type LinkRow = { event_pairing_groups: { event_registrations: CardRow[] }; sign_locked_until: string | null };
type LinkPageRow = {
  event_pairing_groups: { event_registrations: PlayerRow[]; group_no: number; id: string; start_hole: number; tee_time: string | null };
  events: EventRow;
  sign_locked_until: string | null;
};

/** What the database says about a link, and an error instead of "unknown link" when it cannot say. */
async function readLink<Row>(token: string, columns: string) {
  if (!UUID.test(token)) return null;
  const admin = createAdminClient();
  const [open, link] = await Promise.all([
    admin.rpc("score_link_open", { p_token: token }).maybeSingle(),
    admin.from("event_score_links").select(columns).eq("token", token).maybeSingle(),
  ]);
  const error = open.error ?? link.error;
  if (error) {
    logDbError("score_link.read", error);
    throw new Error("SCORE_LINK_READ");
  }
  if (!open.data || !link.data) return null;
  return { link: link.data as unknown as Row, open: open.data as OpenRow };
}

function toGroupNow(open: OpenRow, link: LinkRow): GroupNow {
  return {
    cards: link.event_pairing_groups.event_registrations.filter((row) => isPairable(row.status)).map(toGroupCard),
    mode: parseScorerMode(open.scorer_mode),
    now: new Date().toISOString(),
    open: open.state === "ok",
    pinLockedUntil: link.sign_locked_until,
    scorer: open.scorer,
  };
}

/** The cards of the link's group as they are now, for the answer to a phone. Null: unknown link. */
export async function loadLinkGroup(token: string): Promise<GroupNow | null> {
  const found = await readLink<LinkRow>(token, `sign_locked_until, event_pairing_groups(event_registrations(${cardColumns}))`);
  return found && toGroupNow(found.open, found.link);
}

export type ScoreLink = {
  boardHref: string | null;
  event: { date: string; id: string; name: string };
  group: { id: string; no: number; startHole: number; teeTime: string | null };
  metric: LiveMetric;
  players: LiveScorerPlayer[];
  /** The result is announced: that is why the page is closed. */
  published: boolean;
  rule: ScorerRule;
  /** ok, off (staff switched it off), early (before the day), closed */
  state: OpenRow["state"];
};

/** Everything the group's score page shows. Null: unknown link. Players only while the link works. */
export async function loadScoreLink(token: string): Promise<ScoreLink | null> {
  const found = await readLink<LinkPageRow>(
    token,
    `sign_locked_until, events(${eventColumns}), event_pairing_groups(id, group_no, tee_time, start_hole, event_registrations(${playerColumns}))`,
  );
  if (!found) return null;
  const { event_pairing_groups: group, events: event } = found.link;
  const rules = parseRules(event.competitions?.rules);
  const metric = liveMetric(rules);
  const rows = found.open.state === "ok" ? group.event_registrations.filter((row) => isPairable(row.status)) : [];
  return {
    boardHref: boardHref(event),
    event: { date: event.event_date, id: event.id, name: event.name },
    group: { id: group.id, no: group.group_no, startHole: group.start_hole, teeTime: group.tee_time },
    metric,
    players: await toScorerPlayers(event, rows, rules, metric, null),
    published: event.competitions?.status === "published",
    rule: { mode: parseScorerMode(found.open.scorer_mode), scorer: found.open.scorer },
    state: found.open.state,
  };
}

// ---------- a signed-in player's group ----------

type MemberRow = PlayerRow & { event_pairing_groups: { group_no: number; scorer_registration_id: string | null; start_hole: number; tee_time: string | null } | null };

/** The rule for a group read by its players: the named person counts while they are still in it. */
function toRule(event: Pick<EventRow, "competitions"> | undefined, scorerId: string | null | undefined, rows: { id: string }[]): ScorerRule {
  const mode = parseScorerMode(event?.competitions?.scorer_mode);
  return { mode, scorer: mode === "one" && rows.some((row) => row.id === scorerId) ? (scorerId ?? null) : null };
}

/** The players my_live_scoring() listed for this member (`me` is their own registration). */
export async function loadMemberGroup(eventId: string, registrationIds: string[], me: string | null) {
  const admin = createAdminClient();
  const [eventResult, playersResult] = await Promise.all([
    admin.from("events").select(eventColumns).eq("id", eventId).maybeSingle(),
    admin.from("event_registrations").select(`${playerColumns}, event_pairing_groups(group_no, tee_time, start_hole, scorer_registration_id)`).in("id", registrationIds),
  ]);
  if (eventResult.error) logDbError("member.live event", eventResult.error);
  if (playersResult.error) logDbError("member.live players", playersResult.error);
  const event = eventResult.data as unknown as EventRow | null;
  const rows = ((playersResult.data ?? []) as unknown as MemberRow[]).filter((row) => isPairable(row.status));
  if (!event?.competitions || !rows.length) return null;
  const rules = parseRules(event.competitions.rules);
  const metric = liveMetric(rules);
  const group = rows[0].event_pairing_groups;
  return {
    boardHref: boardHref(event),
    event: { date: event.event_date, name: event.name },
    format: rules.format,
    group: group ? { no: group.group_no, startHole: group.start_hole, teeTime: group.tee_time } : null,
    metric,
    players: await toScorerPlayers(event, rows, rules, metric, me),
    rule: toRule(event, group?.scorer_registration_id, rows),
  };
}

type RuleRow = Pick<PlayerRow, "guest_name" | "id" | "members" | "status"> & {
  event_pairing_groups: { scorer_registration_id: string | null } | null;
  events: Pick<EventRow, "competitions">;
};

/** For the member page on the day: who types in this member's group, and the named person's name. */
export async function loadMemberRule(registrationIds: string[]): Promise<{ rule: ScorerRule; scorerName: string | null }> {
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select("id, status, guest_name, members(full_name, nickname), event_pairing_groups(scorer_registration_id), events(competitions(scorer_mode))")
    .in("id", registrationIds);
  if (error) logDbError("member.live rule", error);
  const rows = ((data ?? []) as unknown as RuleRow[]).filter((row) => isPairable(row.status));
  const rule = toRule(rows[0]?.events, rows[0]?.event_pairing_groups?.scorer_registration_id, rows);
  const scorer = rows.find((row) => row.id === rule.scorer);
  return { rule, scorerName: scorer ? groupName(scorer) : null };
}

/** The same cards again, for the answer to a signed-in phone. */
export async function loadMemberCards(registrationIds: string[]): Promise<GroupNow | null> {
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select(`${cardColumns}, event_pairing_groups(scorer_registration_id), events(competitions(scorer_mode))`)
    .in("id", registrationIds);
  if (error) logDbError("member.live cards", error);
  const rows = ((data ?? []) as unknown as (CardRow & { event_pairing_groups: { scorer_registration_id: string | null } | null; events: EventRow })[]).filter((row) =>
    isPairable(row.status),
  );
  if (!rows.length) return null;
  return {
    cards: rows.map(toGroupCard),
    now: new Date().toISOString(),
    // my_live_scoring() lists players only while scoring is open
    open: true,
    pinLockedUntil: null,
    ...toRule(rows[0].events, rows[0].event_pairing_groups?.scorer_registration_id, rows),
  };
}

// ---------- one entrant ----------

type EntrantRow = CardRow & {
  event_pairing_groups: {
    event_registrations: { id: string; status: string }[];
    event_score_links: { enabled: boolean; token: string } | null;
    group_no: number;
    scorer_registration_id: string | null;
  } | null;
  events: EventRow;
  golf_course_tees: CourseTeeRow | null;
};

/** The entrant's card on the day: the way to their group's score page while it works, and the holes so far. */
export async function loadEntrantCard(registrationId: string) {
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select(
      `${cardColumns}, golf_course_tees(id, name, course_id, course_rating, slope_rating, par, stroke_index), event_pairing_groups(group_no, scorer_registration_id, event_score_links(token, enabled), event_registrations(id, status)), events(${eventColumns})`,
    )
    .eq("id", registrationId)
    .maybeSingle();
  if (error) logDbError("entry.scorecard", error);
  const row = data as unknown as EntrantRow | null;
  if (!row?.events.competitions || !isPairable(row.status)) return null;
  const { events: event, event_pairing_groups: group } = row;
  const rules = parseRules(event.competitions?.rules);
  const link = group?.event_score_links;
  const works =
    link &&
    linkWorks({
      archived: Boolean(event.archived_at),
      competitionStatus: event.competitions?.status ?? null,
      enabled: link.enabled,
      eventDate: event.event_date,
      eventStatus: event.status,
      playerScoring: Boolean(event.competitions?.player_scoring),
      today: bangkokToday(),
    });
  return {
    card: toGroupCard(row),
    groupNo: group?.group_no ?? null,
    pars: rulesForTee(rules, playerTeeFor(rules, row.golf_course_tees, event.course_id)).pars,
    scoreHref: works ? `/score/${link.token}` : null,
    types: cardsToType(toRule(event, group?.scorer_registration_id, (group?.event_registrations ?? []).filter((mate) => isPairable(mate.status))), row.id),
  };
}
