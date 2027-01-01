/**
 * รับสมัครเรียน: public golf-course sign-up (no login, first come first served), first run as
 * "half-half-69". Data lives in the Postgres schema `hh69` (migrations 20261203090000 onward); every
 * name in the code is prefixed `hh69` / `Hh69` so it never overlaps the PEAGC app. Screens and links
 * do not say half-half-69: each cohort has its own link name (slug), e.g. /enroll/half-half-70.
 */

/** Public sign-up: /enroll = the current cohort, /enroll/<slug> = one cohort. */
export const HH69_PATH = "/enroll";
export const HH69_ADMIN_PATH = "/admin/enroll";
export const HH69_API_PATH = "/api/half-half-69";

export function hh69CohortPath(slug: string) {
  return `${HH69_PATH}/${encodeURIComponent(slug)}`;
}

export type Hh69RegMode = "auto" | "open" | "closed";

/**
 * hh69.cohorts row (โครงการ = one project: one course of session_count weekly sessions, its own link,
 * page text, terms and registration window).
 * Its rounds are class groups (กลุ่มเรียน) that each meet once a week, session_count times.
 */
export type Hh69Cohort = {
  id: string;
  club_id: string | null;
  /** Link name: the sign-up page is /enroll/<slug>. */
  slug: string;
  title: string;
  mode: Hh69RegMode;
  open_at: string | null;
  close_at: string | null;
  max_per_person: number;
  terms_md: string;
  terms_version: number;
  must_scroll: boolean;
  member_lookup_url: string | null;
  member_lookup_label: string;
  require_nickname: boolean;
  require_member_no: boolean;
  require_line_id: boolean;
  require_roster: boolean;
  is_published: boolean;
  /**
   * โครงการทดสอบ: made to try the sign-up for real (usually a copy). Its own link works when
   * published, but /enroll never opens it, its page says it is a test, and it can be deleted
   * together with its bookings.
   */
  is_test: boolean;
  /** Sessions (ครั้ง) of the course: every class group meets this many times, once a week. */
  session_count: number;
  /** Bangkok dates "YYYY-MM-DD" with no class; a group meeting that day finishes a week later. */
  skip_dates: string[];
  /** Heading of the project's sign-up page (e.g. the club's name). */
  page_title: string;
  /** Contact line at the foot of the project's sign-up page; blank hides it. */
  contact_text: string;
  created_at: string;
  updated_at: string;
};

/**
 * hh69.rounds row = one class group (กลุ่มเรียน): starts_at / ends_at are its first session; it meets
 * at that time every week on its weekdays. `booked` is maintained only by the database functions.
 */
export type Hh69Round = {
  id: string;
  cohort_id: string;
  starts_at: string;
  ends_at: string;
  /**
   * Every weekday the group meets (0 = Sunday, Bangkok), e.g. [1, 4] = Monday and Thursday; empty =
   * only the weekday of starts_at. Read it through hh69RoundWeekdays(). Missing before migration
   * 20261205090000.
   */
  weekdays?: number[];
  /** Name shown to learners. */
  coach: string;
  /** The same person on the club's list of instructors; read by hh69LoadRounds only. */
  coach_id?: string | null;
  location: string;
  capacity: number;
  booked: number;
  is_open: boolean;
};

/** hh69.bookings row (admin only; personal data). */
export type Hh69Booking = {
  id: string;
  ref: string;
  cohort_id: string;
  round_id: string;
  emp_id: string;
  first_name: string;
  last_name: string;
  nickname: string | null;
  member_no: string | null;
  phone: string;
  line_id: string | null;
  terms_version: number;
  consented_at: string;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  anonymized_at: string | null;
};

/** hh69.settings singleton: text of the pages that have no project (no project open, unknown link). */
export type Hh69Settings = { page_title: string; contact_text: string };

/** Public payload of hh69.get_availability(): counts only, plus database time. */
export type Hh69AvailabilityRound = Pick<Hh69Round, "booked" | "capacity" | "coach" | "ends_at" | "id" | "is_open" | "location" | "starts_at" | "weekdays">;
export type Hh69Availability = {
  server_now: string;
  cohort: {
    id: string;
    title: string;
    mode: Hh69RegMode;
    open_at: string | null;
    close_at: string | null;
    terms_version: number;
    max_per_person: number;
    /** Missing until migration 20261203110000 runs; read them through hh69Schedule(). */
    slug?: string;
    session_count?: number;
    skip_dates?: string[];
    is_open: boolean;
  };
  rounds: Hh69AvailabilityRound[];
};

/** Applicant fields sent to hh69.book_rounds (the database re-validates every one). */
export type Hh69Applicant = {
  first_name: string;
  last_name: string;
  nickname: string | null;
  emp_id: string;
  member_no: string | null;
  phone: string;
  line_id: string | null;
};

export type Hh69BookingResult =
  | { ok: true; ref: string; confirmedAt: string; items: { roundId: string; queueNo: number; capacity: number }[] }
  | { ok: false; code: Hh69ErrorCode; detail?: string };

/** Error codes raised by hh69.book_rounds (P0001 message) plus the ones the server action adds. */
export type Hh69ErrorCode =
  | "EMPTY"
  | "INVALID"
  | "NOT_FOUND"
  | "CLOSED"
  | "TERMS_CHANGED"
  | "NOT_MEMBER"
  | "DUP"
  | "ROUND_NOT_FOUND"
  | "ROUND_CLOSED"
  | "FULL"
  | "BOT"
  | "RATE_LIMIT"
  | "NETWORK"
  | "ERROR";
