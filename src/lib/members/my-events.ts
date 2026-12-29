// One person's own competitions and outings. A single query reads everything the member page, the
// sign-up history and the staff member page say about them, and what is not published yet
// (pairings, selection) does not leave this file.

import type { SupabaseClient } from "@supabase/supabase-js";

import { type ReviewStatus, type SelectionResult, reviewStatusLabels, usesEntryForm } from "../entries/labels";
import { type EntryPayState, entryPay } from "../entries/pay-state";
import { type EntrySituation, bangkokDate, entryPaymentState, entrySituation, entryWithdrawal } from "../entries/state";
import { type StatusTone, statusTone } from "../status";
import { registrationStatusLabels } from "./member-360";

const columns = `id, event_id, status, created_at, checked_in_at, division, flight, overall_rank, gross_score, net_score, stableford_points, score_status,
  events(name, event_type, event_date, tee_off_time, venue, member_price, status, archived_at, entry_mode, slip_with_entry, pairing_published_at, selection_enabled, selection_published_at, competitions(status)),
  event_pairing_groups(group_no, tee_time, start_hole),
  event_entries(review_status, review_reason),
  event_selections(result),
  payment_records(status, created_at), verified_scores(id)`;

/** Enough for years of outings; the oldest fall off the end of the history. */
const LIMIT = 100;

/** The database answers a related row as an object, or as a list of one. */
type Related<T> = T | T[] | null;

export type MyEventRow = {
  checked_in_at: string | null;
  created_at: string;
  division: string | null;
  event_entries: Related<{ review_reason: string | null; review_status: ReviewStatus }>;
  event_id: string;
  event_pairing_groups: Related<{ group_no: number; start_hole: number | null; tee_time: string | null }>;
  event_selections: Related<{ result: SelectionResult }>;
  events: Related<{
    archived_at: string | null;
    competitions: Related<{ status: string }>;
    entry_mode: string;
    event_date: string;
    event_type: string | null;
    member_price: number | string | null;
    name: string;
    pairing_published_at: string | null;
    selection_enabled: boolean;
    selection_published_at: string | null;
    slip_with_entry: boolean;
    status: string;
    tee_off_time: string | null;
    venue: string | null;
  }>;
  flight: string | null;
  gross_score: number | null;
  id: string;
  net_score: number | string | null;
  overall_rank: number | null;
  payment_records: { created_at: string; status: string }[] | null;
  score_status: string | null;
  stableford_points: number | string | null;
  status: string;
  verified_scores: { id: string }[];
};

export type MyEvent = {
  /** Today or still to come, and not given up. Lists about "what is next" show only these. */
  ahead: boolean;
  /** Cancelling it now: the person can, has to ask staff because the club has the slip, or nobody can. */
  cancel: ReturnType<typeof entryWithdrawal>;
  checkedInAt: string | null;
  date: string;
  division: string | null;
  eventId: string;
  fee: number;
  group: { no: number; startHole: number | null; teeTime: string | null } | null;
  /** event_registrations.id */
  id: string;
  name: string;
  /** This person entered on the form, whatever way in the event offers by now: corrections and slips go through the entry. */
  onForm: boolean;
  /** The club waits for a slip from this person. */
  owesSlip: boolean;
  pay: EntryPayState;
  /** What staff wrote when they sent the entry back or turned it down. */
  reason: string | null;
  /** Null until a score has been entered. `rank` counts the division when the event ranks its divisions apart. */
  score: { flight: string | null; gross: number | null; net: number | null; points: number | null; rank: number | null; status: string } | null;
  selection: SelectionResult | null;
  signedUpAt: string;
  situation: EntrySituation;
  status: string;
  teeOff: string | null;
  type: string | null;
  venue: string | null;
};

function one<T>(value: Related<T> | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

const number = (value: number | string | null) => (value === null ? null : Number(value));

/** Null for an event the reader may not see. `seesMoney` false: staff without a finance role. */
export function readMyEvent(row: MyEventRow, now: Date, seesMoney = true): MyEvent | null {
  const event = one(row.events);
  if (!event) return null;
  const { status } = row;
  const entry = one(row.event_entries);
  const group = one(row.event_pairing_groups);
  const onForm = Boolean(entry);
  const fee = Number(event.member_price ?? 0);
  const today = bangkokDate(now);
  const payments = [...(row.payment_records ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const payment = entryPaymentState(payments.map((item) => item.status));
  const pay = entryPay({ eventDate: event.event_date, eventStatus: event.status, fee, payments, registrationStatus: status, slipWithEntry: onForm && event.slip_with_entry, today });
  // On an outing people sign up for with one press the group shows as soon as staff set it, as before.
  const shownGroup = group && (!usesEntryForm(event.entry_mode) || event.pairing_published_at) ? group : null;
  const selectionOut = event.selection_enabled && Boolean(event.selection_published_at);
  const scored = Boolean(row.score_status) && row.score_status !== "not_entered";
  const situation = entrySituation(
    {
      cardVerified: row.verified_scores.length > 0,
      checkedIn: Boolean(row.checked_in_at),
      eventDate: event.event_date,
      // Kept as history: over, whatever its day was.
      eventStatus: event.archived_at ? "completed" : event.status,
      hasFee: fee > 0,
      inPublishedDraw: Boolean(shownGroup),
      needsReview: onForm,
      payment: seesMoney ? payment : undefined,
      registrationStatus: status,
      resultsPublished: selectionOut || [event.competitions].flat().some((competition) => competition?.status === "published"),
      reviewStatus: entry?.review_status ?? "approved",
      slipWithEntry: onForm && event.slip_with_entry,
    },
    now,
  );
  const ahead = event.event_date >= today && !event.archived_at && situation !== "withdrawn" && situation !== "no_show";

  return {
    ahead,
    cancel: ahead && event.status === "open" && !row.checked_in_at ? entryWithdrawal(situation, { payment, registrationStatus: status }) : null,
    checkedInAt: row.checked_in_at,
    date: event.event_date,
    division: row.division,
    eventId: row.event_id,
    fee,
    group: shownGroup && { no: shownGroup.group_no, startHole: shownGroup.start_hole, teeTime: shownGroup.tee_time },
    id: row.id,
    name: event.name,
    onForm,
    // With one press people may also pay after the day, until staff finish or put away the event.
    owesSlip: !event.archived_at && (onForm && seesMoney ? pay.canSend : status === "pending_payment" && fee > 0 && ["closed", "open"].includes(event.status)),
    pay: seesMoney ? pay.state : "none",
    reason: situation === "returned" || situation === "rejected" ? (entry?.review_reason ?? null) : null,
    score: scored
      ? {
          flight: row.flight,
          gross: row.gross_score,
          net: number(row.net_score),
          points: number(row.stableford_points),
          rank: row.overall_rank,
          status: row.score_status as string,
        }
      : null,
    selection: selectionOut ? (one(row.event_selections)?.result ?? null) : null,
    signedUpAt: row.created_at,
    situation,
    status,
    teeOff: event.tee_off_time,
    type: event.event_type,
    venue: event.venue,
  };
}

/** One of the member's own, for an action on it: decided by the same rule as the button. Null when it is not theirs. */
export async function loadMyEvent(db: SupabaseClient, memberId: string, registrationId: string) {
  const { data } = await db.from("event_registrations").select(columns).eq("id", registrationId).eq("member_id", memberId).maybeSingle();
  return data ? readMyEvent(data as unknown as MyEventRow, new Date()) : null;
}

/** Newest first. `db` is the session of whoever looks: the person themselves, or staff of the club. */
export async function loadMyEvents(db: SupabaseClient, memberId: string, seesMoney = true) {
  const { data, error } = await db.from("event_registrations").select(columns).eq("member_id", memberId).order("created_at", { ascending: false }).limit(LIMIT);
  const now = new Date();
  return { error, events: ((data ?? []) as unknown as MyEventRow[]).flatMap((row) => readMyEvent(row, now, seesMoney) ?? []) };
}

const states: Partial<Record<EntrySituation, { label: string; tone: StatusTone }>> = {
  event_cancelled: { label: "กิจกรรมถูกยกเลิก", tone: "danger" },
  over: { label: "ผ่านไปแล้ว", tone: "neutral" },
  pay: { label: "รอชำระเงิน", tone: "warning" },
  pay_again: { label: "สลิปไม่ผ่านการตรวจ", tone: "danger" },
  rejected: { label: reviewStatusLabels.rejected, tone: "danger" },
  results: { label: "ประกาศผลแล้ว", tone: "success" },
  returned: { label: reviewStatusLabels.returned, tone: "warning" },
  review: { label: registrationStatusLabels.pending_review, tone: "warning" },
  slip_review: { label: registrationStatusLabels.payment_review, tone: "warning" },
  waitlist: { label: registrationStatusLabels.waitlist, tone: "warning" },
};

/** Where it stands, for the badge. While the club still decides, also what became of the money. */
export function eventState({ checkedInAt, pay, situation, status }: Pick<MyEvent, "checkedInAt" | "pay" | "situation" | "status">): { label: string; tone: StatusTone } {
  const state = states[situation];
  if (!state) {
    const shown = checkedInAt && status !== "cancelled" && status !== "no_show" ? "checked_in" : status;
    return { label: registrationStatusLabels[shown] ?? shown, tone: statusTone("registration", shown) };
  }
  const deciding = situation === "returned" || situation === "review" || situation === "waitlist";
  const money = !deciding ? "" : pay === "checking" ? " · ส่งสลิปแล้ว" : pay === "accepted" ? " · ได้รับเงินแล้ว" : "";
  return { ...state, label: state.label + money };
}

/** Money that comes back, or came back, to somebody who does not take part. */
export function refundNote({ pay }: Pick<MyEvent, "pay">) {
  if (pay === "refund-due") return "ชมรมจะคืนเงิน";
  return pay === "refunded" ? "คืนเงินแล้ว" : null;
}

/** This person has to do something themselves: correct the entry or send a slip. */
export function needsAction({ owesSlip, situation }: Pick<MyEvent, "owesSlip" | "situation">) {
  return situation === "returned" || owesSlip;
}

/** A score the club has checked. Until then only the player sees it, marked as being checked. */
export function checkedScore({ score }: Pick<MyEvent, "score">) {
  return score?.status === "verified" || score?.status === "published" ? score : null;
}

/** "อันดับ 3"; "อันดับในประเภท 3" where each division was ranked by itself, "อันดับรวม 3" where flights came on top of one ranking. */
export function rankLabel({ division, score }: Pick<MyEvent, "division" | "score">) {
  if (!score?.flight) return "อันดับ";
  return score.flight === division ? "อันดับในประเภท" : "อันดับรวม";
}

/** Everything about one of the person's own events. */
export function myEventLink({ id, type }: Pick<MyEvent, "id" | "type">) {
  return { href: `/member/events/${id}`, label: type === "tournament" ? "ดูรายละเอียดการแข่งขัน" : "ดูรายละเอียดกิจกรรม" };
}

/** Staff can read every registration, so "it is mine" is always checked, never assumed. */
export function isOwnRegistration(row: { members: Related<{ user_id: string | null }> } | null | undefined, userId: string | null | undefined) {
  return Boolean(userId) && one(row?.members)?.user_id === userId;
}

/** Where a notice leads: the page it names inside the app, else the event it is about. */
export function noticeLink(metadata: unknown): string | null {
  const { event_id: eventId, link, registration_id: registrationId } = (metadata ?? {}) as Record<string, unknown>;
  // "//elsewhere.example" and "/\elsewhere.example" would leave the app.
  if (typeof link === "string" && /^\/(?![/\\])/.test(link)) return link;
  if (typeof registrationId === "string" && registrationId) return `/member/events/${registrationId}`;
  return typeof eventId === "string" && eventId ? `/events/${eventId}` : null;
}
