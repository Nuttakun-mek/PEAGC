// Where an event's sign-up and one person's entry stand. Pure functions: the public pages, the
// member page and the staff pages all read the same answer.

import type { ReviewStatus, SelectionResult } from "./labels";

export type EntryWindow =
  /** The form takes entries now (a full event puts people on the waiting list). */
  | "open"
  /** Published, but the opening time has not come. */
  | "not_yet"
  /** The closing time has passed, staff closed it, or the day is over. */
  | "closed";

export type EntryWindowEvent = {
  entryCloseAt: string | null;
  entryOpenAt: string | null;
  eventDate: string;
  status: string;
};

/** YYYY-MM-DD of `now` in Thailand. */
export function bangkokDate(now: Date) {
  return now.toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
}

/** Every seat is taken: who enters now joins the waiting list. The same rule as submit_event_entry. */
export function entryFull(event: { capacity: number | null; seats: number }) {
  return Boolean(event.capacity && event.capacity > 0 && event.seats >= event.capacity);
}

/** The same rule as submit_event_entry in the database. */
export function entryWindow(event: EntryWindowEvent, now: Date = new Date()): EntryWindow {
  if (event.status !== "open" || event.eventDate < bangkokDate(now)) return "closed";
  if (event.entryCloseAt && now >= new Date(event.entryCloseAt)) return "closed";
  if (event.entryOpenAt && now < new Date(event.entryOpenAt)) return "not_yet";
  return "open";
}

export type EntryStepKey = "apply" | "review" | "pay" | "draw" | "play" | "result";
export type EntryStepState = "done" | "current" | "waiting" | "problem";
export type EntryStep = { key: EntryStepKey; label: string; state: EntryStepState };

/**
 * The money of one entry, read from its payments: none sent, slip being checked, accepted,
 * refused (a new slip is needed), or given back.
 */
export type EntryPaymentState = "none" | "review" | "approved" | "rejected" | "refunded";

/** From the statuses of an entry's payment_records, newest first. */
export function entryPaymentState(statuses: readonly string[]): EntryPaymentState {
  if (statuses.includes("approved")) return "approved";
  if (statuses.includes("review")) return "review";
  const newest = statuses.find((status) => status === "rejected" || status === "refunded");
  return (newest as EntryPaymentState | undefined) ?? "none";
}

export type EntryProgress = {
  checkedIn: boolean;
  /** The event has a fee. */
  hasFee: boolean;
  /** The pairings are published and this person has a group. */
  inPublishedDraw: boolean;
  /** Every hole confirmed: the card counts. */
  cardVerified: boolean;
  /** The event asks for an eligibility check. */
  needsReview: boolean;
  /** Leave out when the page has not read the payments: then only the registration's status counts. */
  payment?: EntryPaymentState;
  registrationStatus: string;
  /** Results (or the selection) of the event are out. */
  resultsPublished: boolean;
  reviewStatus: ReviewStatus;
  /** events.slip_with_entry: the slip came with the form, and the club checks the person and the money together. */
  slipWithEntry?: boolean;
};

const stepLabels: Record<EntryStepKey, string> = {
  apply: "สมัคร",
  draw: "จัดก๊วน",
  pay: "ชำระเงิน",
  play: "แข่งขัน",
  result: "ประกาศผล",
  review: "ตรวจสิทธิ์",
};

const settledStatuses = ["registered", "paid", "checked_in"];

/** The entrant still has to send money (or a slip that can be read). Somebody in the queue pays only once there is a place. */
export function entryOwesMoney(progress: Pick<EntryProgress, "hasFee" | "payment" | "registrationStatus" | "slipWithEntry">) {
  if (!progress.hasFee) return false;
  const status = progress.registrationStatus;
  const payment = progress.payment ?? (status === "pending_payment" ? "none" : "review");
  if (payment === "review" || payment === "approved") return false;
  if (status === "pending_payment" || status === "payment_review") return true;
  return status === "pending_review" && (Boolean(progress.slipWithEntry) || payment === "rejected");
}

/**
 * Where one entrant stands, as steps. Exactly one step is "current" (or "problem") until the end,
 * and steps the event does not have are left out.
 *
 * Slip with the form (the usual way): สมัคร → ตรวจสอบ → จัดก๊วน → แข่งขัน → ประกาศผล, where ตรวจสอบ is the
 * club checking the person and the slip. ชำระเงิน stands in between only while money or a readable
 * slip is still missing (promoted from the waiting list, slip refused).
 * Paying after the check: สมัคร → ตรวจสิทธิ์ → ชำระเงิน → จัดก๊วน → แข่งขัน → ประกาศผล.
 */
export function entrySteps(progress: EntryProgress): EntryStep[] {
  const { registrationStatus: status } = progress;
  const together = Boolean(progress.slipWithEntry && progress.hasFee);
  const sentBack = progress.reviewStatus === "returned" || progress.reviewStatus === "rejected";
  const settled = settledStatuses.includes(status) || status === "no_show";
  // Once the results are out the round is over, also for a card that was never completed.
  const over = progress.resultsPublished && settled;
  const done: Record<EntryStepKey, boolean> = {
    apply: true,
    draw: progress.inPublishedDraw || progress.checkedIn || progress.cardVerified || over,
    pay: settled,
    play: progress.cardVerified || over,
    result: progress.resultsPublished,
    review: together ? settled : progress.reviewStatus === "approved",
  };
  const problem: Partial<Record<EntryStepKey, boolean>> = {
    pay: progress.payment === "rejected" && entryOwesMoney(progress),
    review: sentBack,
  };
  const check: EntryStepKey[] = together
    ? [...(entryOwesMoney(progress) && !sentBack ? (["pay"] as const) : []), "review"]
    : [...(progress.needsReview ? (["review"] as const) : []), ...(progress.hasFee ? (["pay"] as const) : [])];
  const keys: EntryStepKey[] = ["apply", ...check, "draw", "play", "result"];
  const stopped = status === "cancelled";
  let open = !stopped;
  return keys.map((key) => {
    const label = key === "review" && together ? "ตรวจสอบ" : stepLabels[key];
    // A later step never shows as finished while an earlier one is still open.
    if (open && done[key]) return { key, label, state: "done" };
    if (stopped && key === "apply") return { key, label, state: "done" };
    if (!open) return { key, label, state: "waiting" };
    open = false;
    return { key, label, state: problem[key] ? "problem" : "current" };
  });
}

/** What the entrant's own page is about right now: exactly one of these, in this order of importance. */
export type EntrySituation =
  /** The club called the event off. */
  | "event_cancelled"
  /** Staff turned the entry down. */
  | "rejected"
  /** Withdrawn by the entrant, or cancelled by staff. */
  | "withdrawn"
  /** Staff sent it back to be corrected. */
  | "returned"
  | "waitlist"
  /** Money has not been sent yet. */
  | "pay"
  /** The slip was refused. */
  | "pay_again"
  /** The club is checking the entry (and the slip that came with it). */
  | "review"
  /** Only the slip is still being checked. */
  | "slip_review"
  /** Everything is in order; no group yet. */
  | "draw"
  /** Group and tee time are out. */
  | "ready"
  /** The day itself. */
  | "playing"
  | "awaiting_results"
  | "results"
  | "no_show"
  /** The day has passed without this entry taking part. */
  | "over";

export function entrySituation(entry: EntryProgress & { eventDate: string; eventStatus: string }, now: Date = new Date()): EntrySituation {
  const { registrationStatus: status, reviewStatus } = entry;
  if (entry.eventStatus === "cancelled") return "event_cancelled";
  if (status === "cancelled") return reviewStatus === "rejected" ? "rejected" : "withdrawn";
  if (status === "no_show") return "no_show";

  const today = bangkokDate(now);
  const settled = settledStatuses.includes(status);
  const tookPart = settled || entry.checkedIn || entry.cardVerified;
  if (entry.resultsPublished && tookPart) return "results";
  if (entry.eventDate < today || entry.eventStatus === "completed") return tookPart || entry.inPublishedDraw ? "awaiting_results" : "over";

  if (reviewStatus === "returned" && (status === "pending_review" || status === "waitlist")) return "returned";
  if (status === "waitlist") return "waitlist";
  if (entryOwesMoney(entry)) return entry.payment === "rejected" ? "pay_again" : "pay";
  if (status === "pending_review") return "review";
  if (entry.cardVerified) return "awaiting_results";
  if (entry.inPublishedDraw && (entry.checkedIn || entry.eventDate === today)) return "playing";
  if (!settled) return "slip_review";
  return entry.inPublishedDraw ? "ready" : "draw";
}

/**
 * Taking the entry back, the same rule as withdraw_event_entry: "self" until the club holds money for
 * it, then "ask" (staff have to give it back). Null once there is nothing left to withdraw from.
 */
export function entryWithdrawal(situation: EntrySituation, entry: Pick<EntryProgress, "payment" | "registrationStatus">): "self" | "ask" | null {
  if (["event_cancelled", "rejected", "withdrawn", "playing", "awaiting_results", "results", "no_show", "over"].includes(situation)) return null;
  const held = entry.payment === "review" || entry.payment === "approved";
  return !held && ["pending_review", "pending_payment", "registered", "waitlist"].includes(entry.registrationStatus) ? "self" : "ask";
}

/** The parts of the entrant's page that other packages fill in. */
export type EntrySection = "group" | "membership" | "payment" | "result" | "scorecard";

/** What the entrant needs next stands on top; a section with nothing to say shows nothing. */
export function entrySectionOrder(situation: EntrySituation): EntrySection[] {
  switch (situation) {
    case "draw":
    case "ready":
      return ["group", "scorecard", "membership", "payment", "result"];
    case "playing":
    case "awaiting_results":
      return ["scorecard", "group", "result", "membership", "payment"];
    case "results":
      return ["result", "scorecard", "group", "membership", "payment"];
    default:
      return ["payment", "group", "scorecard", "result", "membership"];
  }
}

/** Everything the entrant's page says about "my result", once staff have published it. */
export type EntrantSelection = { note: string | null; result: SelectionResult } | null;
