import { hh69ErrorMessage, type Hh69Step } from "./errors";
import { hh69WeekdayName } from "./series";
import type { Hh69Availability, Hh69AvailabilityRound, Hh69Cohort, Hh69ErrorCode, Hh69Settings } from "./types";
import type { Hh69Field } from "./validation";

/**
 * Pure helpers for the public sign-up page (no React, no database), shared by the server page,
 * the wizard and the tests.
 */

/** Cohort fields the public page may see (no club id, no audit columns). */
export type Hh69PublicCohort = Pick<
  Hh69Cohort,
  | "close_at"
  | "contact_text"
  | "id"
  | "is_test"
  | "max_per_person"
  | "member_lookup_label"
  | "member_lookup_url"
  | "mode"
  | "must_scroll"
  | "open_at"
  | "page_title"
  | "require_line_id"
  | "require_member_no"
  | "require_nickname"
  | "require_roster"
  | "session_count"
  | "skip_dates"
  | "slug"
  | "terms_md"
  | "terms_version"
  | "title"
>;

export const HH69_PUBLIC_COHORT_COLUMNS =
  "id, slug, title, page_title, contact_text, mode, open_at, close_at, max_per_person, session_count, skip_dates, terms_md, terms_version, must_scroll, member_lookup_url, member_lookup_label, require_nickname, require_member_no, require_line_id, require_roster, is_test";

/** Title and contact line of a project's page: its own, or the shared text for a blank title. */
export function hh69ProjectSettings(
  cohort: Partial<Pick<Hh69PublicCohort, "contact_text" | "page_title">>,
  fallback: Hh69Settings,
): Hh69Settings {
  return {
    contact_text: typeof cohort.contact_text === "string" ? cohort.contact_text : fallback.contact_text,
    page_title: cohort.page_title?.trim() || fallback.page_title,
  };
}

/** Polling period of the availability numbers (plus 0–500 ms jitter so 500 phones do not tick together). */
export const HH69_POLL_MS = 3000;
export const HH69_POLL_JITTER_MS = 500;

export type Hh69Phase = "before" | "open" | "after" | "closed";

type PhaseInput = { close_at: string | null; mode: Hh69Cohort["mode"]; open_at: string | null };

/** Same rule as hh69.get_availability / book_rounds, evaluated on the (server-synced) clock. */
export function hh69CohortPhase(cohort: PhaseInput, nowMs: number): Hh69Phase {
  if (cohort.mode === "closed") return "closed";
  if (cohort.mode === "open") return "open";
  const openAt = cohort.open_at ? Date.parse(cohort.open_at) : Number.NaN;
  const closeAt = cohort.close_at ? Date.parse(cohort.close_at) : Number.NaN;
  if (!Number.isNaN(openAt) && nowMs < openAt) return "before";
  if (!Number.isNaN(closeAt) && nowMs >= closeAt) return "after";
  return "open";
}

export type Hh69RoundStatus = "open" | "full" | "closed" | "waiting" | "ended";

/** Why a round can or cannot be picked right now. Full/closed win over the cohort phase. */
export function hh69RoundStatus(round: Pick<Hh69AvailabilityRound, "booked" | "capacity" | "is_open">, phase: Hh69Phase): Hh69RoundStatus {
  if (!round.is_open) return "closed";
  if (round.booked >= round.capacity) return "full";
  if (phase === "before") return "waiting";
  if (phase !== "open") return "ended";
  return "open";
}

export function hh69SeatsLeft(round: Pick<Hh69AvailabilityRound, "booked" | "capacity">) {
  return Math.max(0, round.capacity - round.booked);
}

const clock = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Asia/Bangkok" });

/** "17:30–19:00 น." on the Bangkok clock. */
export function hh69RoundTime(round: Pick<Hh69AvailabilityRound, "ends_at" | "starts_at">) {
  return `${clock.format(new Date(round.starts_at))}–${clock.format(new Date(round.ends_at))} น.`;
}

/** The name used in messages about one class group: "กลุ่มทุกวันจันทร์ · 17:30–19:00 น. (โค้ชเอก)". */
export function hh69RoundLabel(round: Pick<Hh69AvailabilityRound, "coach" | "ends_at" | "starts_at">) {
  const coach = round.coach.trim();
  return `กลุ่มทุก${hh69WeekdayName(round.starts_at)} · ${hh69RoundTime(round)}${coach ? ` (${coach})` : ""}`;
}

/** Bangkok calendar day of a round, "2026-12-20", for grouping the list by day. */
export function hh69BangkokDay(iso: string) {
  return new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);
}

const confirmedFormat = new Intl.DateTimeFormat("th-TH", {
  day: "numeric",
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "short",
  second: "2-digit",
  timeZone: "Asia/Bangkok",
  year: "2-digit",
});

/** "16 พ.ย. 69 · 10:00:03 น.": seconds matter for first come, first served. */
export function hh69FormatConfirmedAt(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = Object.fromEntries(confirmedFormat.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.day} ${parts.month} ${parts.year} · ${parts.hour}:${parts.minute}:${parts.second} น.`;
}

export type Hh69AvailabilityDiff = {
  /** Rounds whose numbers (booked / capacity / open) changed: they flash once. */
  changed: string[];
  /** Selected rounds that can no longer be booked because they are full. */
  becameFull: string[];
  /** Selected rounds that were closed or removed by the club. */
  becameClosed: string[];
};

/** What changed between two availability snapshots, and which of the applicant's picks are lost. */
export function hh69DiffAvailability(
  prev: Pick<Hh69Availability, "rounds"> | null,
  next: Pick<Hh69Availability, "rounds">,
  selectedIds: readonly string[],
): Hh69AvailabilityDiff {
  const before = new Map((prev?.rounds ?? []).map((round) => [round.id, round]));
  const after = new Map(next.rounds.map((round) => [round.id, round]));

  const changed: string[] = [];
  for (const round of next.rounds) {
    const old = before.get(round.id);
    if (old && (old.booked !== round.booked || old.capacity !== round.capacity || old.is_open !== round.is_open)) {
      changed.push(round.id);
    }
  }

  const becameFull: string[] = [];
  const becameClosed: string[] = [];
  for (const id of selectedIds) {
    const round = after.get(id);
    if (!round || !round.is_open) becameClosed.push(id);
    else if (round.booked >= round.capacity) becameFull.push(id);
  }
  return { becameClosed, becameFull, changed };
}

/** "{กลุ่ม} เพิ่งเต็มเพราะมีผู้ยืนยันก่อน กรุณาเลือกกลุ่มอื่น" for the picks a new snapshot took away. */
export function hh69LostRoundsMessage(diff: Pick<Hh69AvailabilityDiff, "becameClosed" | "becameFull">, rounds: readonly Hh69AvailabilityRound[]) {
  const label = (id: string) => {
    const round = rounds.find((item) => item.id === id);
    return round ? hh69RoundLabel(round) : "กลุ่มที่เลือก";
  };
  const parts: string[] = [];
  if (diff.becameFull.length) parts.push(`${diff.becameFull.map(label).join(" และ ")} เพิ่งเต็มเพราะมีผู้ยืนยันก่อน กรุณาเลือกกลุ่มอื่น`);
  if (diff.becameClosed.length) parts.push(`${diff.becameClosed.map(label).join(" และ ")} เพิ่งปิดรับ กรุณาเลือกกลุ่มอื่น`);
  return parts.join(" ");
}

export type Hh69ErrorView = {
  message: string;
  step: Hh69Step | "home";
  /** Applicant fields to mark red on step 1. */
  fields: Hh69Field[];
  /** Round ids to take out of the selection (they are full or closed). */
  deselect: string[];
  /** The terms changed: clear the "รับทราบ" tick so the applicant reads them again. */
  clearTerms: boolean;
};

const knownFields = new Set<string>(["emp_id", "first_name", "last_name", "line_id", "member_no", "nickname", "phone"]);

/** Turns a failed booking into what the wizard does: message, step to return to, fields and rounds. */
export function hh69ResolveBookingError(
  code: Hh69ErrorCode,
  detail: string | undefined,
  rounds: readonly Pick<Hh69AvailabilityRound, "coach" | "ends_at" | "id" | "starts_at">[],
): Hh69ErrorView {
  const { message, step } = hh69ErrorMessage(code, detail);
  const round = detail ? rounds.find((item) => item.id === detail) : undefined;
  const view: Hh69ErrorView = {
    clearTerms: code === "TERMS_CHANGED",
    deselect: [],
    fields: [],
    message: message.replace("{round}", round ? hh69RoundLabel(round) : "กลุ่มที่เลือก"),
    step,
  };
  if (code === "INVALID" && detail && knownFields.has(detail)) view.fields = [detail as Hh69Field];
  if (code === "NOT_MEMBER") view.fields = ["emp_id", "member_no"];
  if (code === "DUP") view.fields = ["emp_id"];
  if ((code === "FULL" || code === "ROUND_CLOSED") && detail) view.deselect = [detail];
  return view;
}
