import "server-only";

import { cache } from "react";

import { formatFee, formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { type EntryMode, isEntryMode } from "@/lib/entries/labels";
import { holdsSeat } from "@/lib/events/pairing";
import { prizeTitle } from "@/lib/events/prizes";
import { type BoardView, buildBoardView } from "@/lib/scoring/board-view";
import { loadScoringData, verifiedPlayerInputs } from "@/lib/scoring/data";
import { type CompetitionRules, type Leaderboard, type PlayerResult, computeLeaderboard, defaultRules } from "@/lib/scoring/engine";
import { holeAverages } from "@/lib/scoring/hole-difficulty";
import { computeLiveBoard } from "@/lib/scoring/live";
import { currentCards, liveInputs, loadLiveCards } from "@/lib/scoring/live-load";
import { shortCache } from "@/lib/scoring/short-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";
import { logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

// Read-only data for the public event page, its preview image and the live leaderboard. These
// pages are open to anyone with the link (shared in chat groups), so they read with the service
// role and return only public fields: no phone numbers, member codes or full surnames.

/** Events anyone with the link may see. Drafts, cancelled and archived events stay hidden. */
export const PUBLIC_EVENT_STATUSES = ["open", "closed", "completed"];
/** Competitions whose leaderboard is public: started (scoring) or published. */
export const PUBLIC_COMPETITION_STATUSES = ["scoring", "published"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PublicEvent = {
  capacity: number | null;
  competitionStatus: string | null;
  courseName: string | null;
  description: string | null;
  /** Division names of the event (ชาย, หญิง); empty = everybody plays together. */
  divisions: string[];
  entryCloseAt: string | null;
  /** Who enters how; form events take entries at /apply/<entrySlug>. */
  entryMode: EntryMode;
  entryOpenAt: string | null;
  entrySlug: string | null;
  eventDate: string;
  guestPrice: number;
  id: string;
  includes: string | null;
  memberPrice: number;
  name: string;
  /** The pairings are published: /events/<id>/start-list shows them. */
  pairingPublished: boolean;
  province: string | null;
  seats: number;
  /** The selection is published: /events/<id>/results shows who was picked. */
  selectionPublished: boolean;
  status: string;
  teeOffTime: string | null;
  venue: string | null;
  waitlist: number;
};

export const sampleEventId = "sample-event-1";

export const samplePublicEvent: PublicEvent = {
  capacity: 72,
  competitionStatus: "scoring",
  courseName: "สนามกอล์ฟรอยัล",
  description: "ออกรอบประจำเดือน แบ่งไฟลท์ตามแต้มต่อ มีรางวัลใกล้ธงทุกหลุมพาร์ 3\nพบกันที่คลับเฮาส์ 06:30 น.",
  divisions: [],
  entryCloseAt: null,
  entryMode: "member",
  entryOpenAt: null,
  entrySlug: null,
  eventDate: "2026-12-20",
  guestPrice: 2800,
  id: sampleEventId,
  includes: "ค่ากรีน แคดดี้ อาหารเย็น",
  memberPrice: 2200,
  name: "ออกรอบประจำเดือน ธันวาคม",
  pairingPublished: false,
  province: "ปทุมธานี",
  seats: 64,
  selectionPublished: false,
  status: "open",
  teeOffTime: "07:00:00",
  venue: "สนามกอล์ฟรอยัล",
  waitlist: 0,
};

function canReadPublic() {
  return hasSupabasePublicConfig() && Boolean(process.env.SUPABASE_SECRET_KEY);
}

/** "สมชาย ใจดี", "ชาย" -> "สมชาย ใ. (ชาย)": first name + surname initial for public pages. */
export function publicPlayerName(fullName: string | null | undefined, nickname?: string | null) {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return nickname?.trim() || "ผู้เล่น";
  const surname = parts.slice(1).join("");
  // Skip a leading Thai vowel (เ แ โ ใ ไ) so the initial is a consonant.
  const initial = surname.match(/[^เ-ไ]/u)?.[0];
  const short = initial ? `${parts[0]} ${initial}.` : parts[0];
  return nickname?.trim() ? `${short} (${nickname.trim()})` : short;
}

type PublicEventRow = {
  archived_at: string | null;
  capacity: number | null;
  competitions: { status: string } | null;
  description: string | null;
  entry_close_at: string | null;
  entry_divisions: string[] | null;
  entry_mode: string;
  entry_open_at: string | null;
  entry_slug: string | null;
  event_date: string;
  event_registrations: { status: string }[];
  golf_courses: { name: string; province: string | null } | null;
  guest_price: number | string | null;
  id: string;
  includes: string | null;
  member_price: number | string | null;
  name: string;
  pairing_published_at: string | null;
  selection_enabled: boolean;
  selection_published_at: string | null;
  status: string;
  tee_off_time: string | null;
  venue: string | null;
};

/** One public event in one request (memoised per visit: page, metadata and preview image share it). */
export const loadPublicEvent = cache(async (eventId: string): Promise<PublicEvent | null> => {
  if (eventId === sampleEventId && !canReadPublic()) return samplePublicEvent;
  if (!UUID.test(eventId) || !canReadPublic()) return null;
  const { data, error } = await createAdminClient()
    .from("events")
    .select(
      `id, name, venue, event_date, tee_off_time, capacity, member_price, guest_price, includes, description, status, archived_at,
       entry_mode, entry_slug, entry_open_at, entry_close_at, entry_divisions, pairing_published_at, selection_enabled, selection_published_at,
       golf_courses(name, province), competitions(status), event_registrations(status)`,
    )
    .eq("id", eventId)
    .maybeSingle();
  if (error) logDbError("public.event", error);
  const event = data as unknown as PublicEventRow | null;
  if (!event || event.archived_at || !PUBLIC_EVENT_STATUSES.includes(event.status)) return null;

  return {
    capacity: event.capacity,
    competitionStatus: event.competitions?.status ?? null,
    courseName: event.golf_courses?.name ?? null,
    description: event.description,
    divisions: event.entry_divisions ?? [],
    entryCloseAt: event.entry_close_at,
    entryMode: isEntryMode(event.entry_mode) ? event.entry_mode : "member",
    entryOpenAt: event.entry_open_at,
    entrySlug: event.entry_slug,
    eventDate: event.event_date,
    guestPrice: Number(event.guest_price ?? 0),
    id: event.id,
    includes: event.includes,
    memberPrice: Number(event.member_price ?? 0),
    name: event.name,
    pairingPublished: Boolean(event.pairing_published_at),
    province: event.golf_courses?.province ?? null,
    seats: event.event_registrations.filter((row) => holdsSeat(row.status)).length,
    selectionPublished: Boolean(event.selection_enabled && event.selection_published_at),
    status: event.status,
    teeOffTime: event.tee_off_time,
    venue: event.venue,
    waitlist: event.event_registrations.filter((row) => row.status === "waitlist").length,
  };
});

/** Venue line: the typed venue, else the course name, with the province. */
export function venueText(event: Pick<PublicEvent, "courseName" | "province" | "venue">) {
  const venue = event.venue?.trim() || event.courseName || "";
  if (!venue) return "รอแจ้งสนาม";
  return event.province && !venue.includes(event.province) ? `${venue} จ.${event.province}` : venue;
}

/** One Thai line with date, tee-off, venue and fee: the preview text in chat apps. */
export function eventSummary(event: PublicEvent) {
  return [
    formatThaiDateLong(event.eventDate),
    event.teeOffTime ? `ออกรอบ ${formatThaiTime(event.teeOffTime)}` : null,
    venueText(event),
    `ค่าสมัคร ${formatFee(event.memberPrice)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function leaderboardOpen(event: Pick<PublicEvent, "competitionStatus">) {
  return Boolean(event.competitionStatus && PUBLIC_COMPETITION_STATUSES.includes(event.competitionStatus));
}

// ---------- leaderboard ----------

export type PublicLeaderboard = BoardView;

type CompetitionStamp = {
  id: string;
  live_board_hidden: boolean;
  player_scoring: boolean;
  published_version: number | null;
  rule_version: number;
  status: string;
};

/** The standings of an event, kept for a few seconds: many phones ask at the same time. */
const readBoard = shortCache<BoardView | null>({ ttlMs: 4000 });

/**
 * Leaderboard for the public pages, the same for every visitor. What staff decide (new rules, hide,
 * publish) is read each time and is part of the cache key, so it shows at once; only the scores may
 * be a few seconds old.
 */
export async function loadPublicLeaderboard(eventId: string): Promise<PublicLeaderboard | null> {
  if (eventId === sampleEventId && !canReadPublic()) return sampleLeaderboard();
  if (!UUID.test(eventId) || !canReadPublic()) return null;
  const { data, error } = await createAdminClient()
    .from("events")
    .select("club_id, status, archived_at, competitions(id, status, published_version, rule_version, player_scoring, live_board_hidden)")
    .eq("id", eventId)
    .maybeSingle();
  if (error) logDbError("public.leaderboard", error);
  const event = data as unknown as { archived_at: string | null; club_id: string; competitions: CompetitionStamp | null; status: string } | null;
  const competition = event?.competitions;
  if (!event || event.archived_at || !PUBLIC_EVENT_STATUSES.includes(event.status)) return null;
  if (!competition || !PUBLIC_COMPETITION_STATUSES.includes(competition.status)) return null;
  const { live_board_hidden, player_scoring, published_version, rule_version, status } = competition;
  const key = [eventId, status, published_version, rule_version, player_scoring, live_board_hidden].join(":");
  return readBoard(key, () => computePublicBoard(event.club_id, eventId, competition));
}

type PrizeRow = {
  category: string;
  event_registration_id: string | null;
  flight: string | null;
  guest_name: string | null;
  id: string;
  label: string | null;
  members: { full_name: string; nickname: string | null } | null;
  rank: number;
};

/** Published: the latest published snapshot. Before that: worked out from the cards now. */
async function computePublicBoard(clubId: string, eventId: string, competition: CompetitionStamp): Promise<BoardView | null> {
  const admin = createAdminClient();
  // The service-role client reads like the staff client (same query builder).
  const client = admin as unknown as Awaited<ReturnType<typeof createClient>>;
  const published = competition.status === "published";
  const live = !published && competition.player_scoring;
  const [data, working, snapshot, prizeResult] = await Promise.all([
    loadScoringData(client, clubId, eventId),
    live && !competition.live_board_hidden ? loadLiveCards(client, eventId) : null,
    published
      ? admin.from("leaderboard_snapshots").select("rows").eq("competition_id", competition.id).order("version", { ascending: false }).limit(1).maybeSingle()
      : null,
    admin
      .from("event_prizes")
      .select("id, category, rank, flight, label, guest_name, event_registration_id, members(full_name, nickname)")
      .eq("event_id", eventId)
      .limit(100),
  ]);
  if (!data.rules) return null;
  if (prizeResult.error) logDbError("public.prizes", prizeResult.error);

  const { rules } = data;
  const players = new Map(data.players.map((player) => [player.registrationId, { group: player.groupNo, name: publicPlayerName(player.name, player.nickname) }]));
  const rename = (row: PlayerResult): PlayerResult => ({ ...row, name: players.get(row.id)?.name ?? publicPlayerName(row.name) });
  const announced = snapshot?.data?.rows as Leaderboard | undefined;
  const confirmed = verifiedPlayerInputs(data);
  const board = announced?.overall ? announced : computeLeaderboard(rules, confirmed);
  const field = working ? liveInputs(data, currentCards(data, working), (player) => players.get(player.registrationId)!.name) : null;

  return buildBoardView({
    board: { flights: board.flights.map((flight) => ({ ...flight, players: flight.players.map(rename) })), overall: board.overall.map(rename) },
    computedAt: new Date().toISOString(),
    groupOf: (id) => players.get(id)?.group ?? null,
    holes: holeAverages(rules, field ?? confirmed),
    live: live ? { board: field && computeLiveBoard(rules, field), hidden: !field } : null,
    official: Boolean(announced?.overall),
    playerCount: data.players.length,
    prizes: ((prizeResult.data ?? []) as unknown as PrizeRow[]).map((prize) => ({
      id: prize.id,
      title: prizeTitle(prize),
      winner: prize.members
        ? publicPlayerName(prize.members.full_name, prize.members.nickname)
        : (prize.event_registration_id && players.get(prize.event_registration_id)?.name) || publicPlayerName(prize.guest_name),
    })),
    publishedAt: data.competition?.published_at ?? null,
    rules,
    verifiedCount: data.verified.size,
  });
}

function sampleLeaderboard(): PublicLeaderboard {
  const rules: CompetitionRules = {
    ...defaultRules,
    courseRating: 71.2,
    courseTeeId: "sample-white",
    flights: [
      { maxHandicap: 12, minHandicap: 0, name: "A" },
      { maxHandicap: 36, minHandicap: 12.1, name: "B" },
    ],
    slopeRating: 125,
    teeName: "ทีขาว",
  };
  const redTee = { courseRating: 69.8, id: "sample-red", name: "ทีแดง", pars: defaultRules.pars, slopeRating: 118, strokeIndex: defaultRules.strokeIndex };
  const card = (over: number[]) => defaultRules.pars.map((par, i) => par + (over[i % over.length] ?? 0));
  const players = [
    { handicapIndex: 6.4, id: "s1", name: "สมชาย ใ. (ชาย)", strokes: card([0, 1, 0, 0, 1, 0]) },
    { handicapIndex: 9.0, id: "s2", name: "ประเสริฐ ศ.", strokes: card([1, 0, 1, 1, 0, 0]) },
    { handicapIndex: 14.5, id: "s3", name: "สุรชัย บ.", strokes: card([1, 1, 0, 1]) },
    { handicapIndex: 18.2, id: "s4", name: "สุนีย์ พ. (นี)", strokes: card([1, 1, 2, 0]), tee: redTee },
    { handicapIndex: 22.4, id: "s5", name: "มานพ ใ.", strokes: card([2, 1, 1, 1]) },
    { handicapIndex: 11.0, id: "s6", name: "วิชัย ท.", strokes: card([1, 0, 0, 1, 1, 0]).map((value, i) => (i > 13 ? null : value)) },
  ];
  return buildBoardView({
    board: computeLeaderboard(rules, players),
    computedAt: new Date().toISOString(),
    groupOf: () => null,
    holes: holeAverages(rules, players),
    live: null,
    official: false,
    playerCount: 8,
    prizes: [{ id: "p1", title: prizeTitle({ category: "nearest_pin", label: "หลุม 7", rank: 1 }), winner: "วิชัย ท." }],
    publishedAt: null,
    rules,
    verifiedCount: 6,
  });
}
