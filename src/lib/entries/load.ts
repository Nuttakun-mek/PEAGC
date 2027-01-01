import "server-only";

import { cache } from "react";

import { PUBLIC_EVENT_STATUSES, type PublicEvent, venueText } from "@/lib/events/public";
import { type PaymentSettings, hasReceiverAccount, loadPaymentSettings } from "@/lib/payments/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";
import { logDbError } from "@/lib/supabase/errors";

import type { EntryValues } from "./input";
import { type EntryMode, type ReviewStatus, isEntryMode } from "./labels";
import { type EntryPaymentState, entryFull, entryPaymentState } from "./state";

// What the pages under /apply read. They have no sign-in, so they read with the service role and
// return only what that page shows. An entry is opened by its link alone: its token is never
// returned, logged or put in an error.

/** A failed read must not look like "no such event" or "seats free": the error page asks to try again. */
function stopOn(context: string, error: Parameters<typeof logDbError>[1]) {
  if (!error) return;
  logDbError(context, error);
  throw new Error(`could not read ${context}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type Course = { golf_courses: { name: string; province: string | null } | null };

/** The event as the sign-up pages show it. */
export type EntryEvent = {
  associationLookup: { label: string | null; url: string } | null;
  capacity: number | null;
  clubId: string;
  divisions: string[];
  entryCloseAt: string | null;
  entryMode: EntryMode;
  entryOpenAt: string | null;
  eventDate: string;
  fee: number;
  id: string;
  name: string;
  place: string;
  requireAssociation: boolean;
  /** Entrants have to join the club before the day; they can still enter first. */
  requireClubMember: boolean;
  slipWithEntry: boolean;
  slug: string;
  status: string;
  teeOffTime: string | null;
  /** The announcement to acknowledge; null = the event has none. */
  terms: { markdown: string; mustScroll: boolean; version: number } | null;
};

const eventColumns =
  "id, club_id, name, status, venue, event_date, tee_off_time, capacity, member_price, entry_mode, entry_slug, entry_open_at, entry_close_at, entry_divisions, entry_terms, entry_terms_version, entry_terms_scroll, slip_with_entry, association_lookup_url, association_lookup_label, require_association, require_club_member, golf_courses(name, province)";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- one row of `eventColumns`; the client has no generated types
function toEntryEvent(row: any): EntryEvent {
  const course = (row as Course).golf_courses;
  const place: Pick<PublicEvent, "courseName" | "province" | "venue"> = { courseName: course?.name ?? null, province: course?.province ?? null, venue: row.venue };
  return {
    associationLookup: row.association_lookup_url ? { label: row.association_lookup_label, url: row.association_lookup_url } : null,
    capacity: row.capacity,
    clubId: row.club_id,
    divisions: row.entry_divisions ?? [],
    entryCloseAt: row.entry_close_at,
    entryMode: isEntryMode(row.entry_mode) ? row.entry_mode : "member",
    entryOpenAt: row.entry_open_at,
    eventDate: row.event_date,
    fee: Number(row.member_price ?? 0),
    id: row.id,
    name: row.name,
    place: venueText(place),
    requireAssociation: row.require_association,
    requireClubMember: row.require_club_member,
    slipWithEntry: row.slip_with_entry,
    slug: row.entry_slug,
    status: row.status,
    teeOffTime: row.tee_off_time,
    terms: row.entry_terms?.trim() ? { markdown: row.entry_terms, mustScroll: row.entry_terms_scroll, version: row.entry_terms_version } : null,
  };
}

/** The event behind /apply/<link name>; null for an unknown link, a draft or an archived event. */
export const loadEntryEvent = cache(async (typedSlug: string): Promise<EntryEvent | null> => {
  // Phones write the first letter of a typed address as a capital.
  const slug = typedSlug.toLowerCase();
  if (!LINK_NAME.test(slug) || !hasSupabasePublicConfig()) return null;
  const { data, error } = await createAdminClient()
    .from("events")
    .select(eventColumns)
    .eq("entry_slug", slug)
    .is("archived_at", null)
    .in("status", ["open", "closed", "completed", "cancelled"])
    .maybeSingle();
  stopOn("entry.event", error);
  return data ? toEntryEvent(data) : null;
});

/** The signed-in person's own place in the club, and what the form can fill in for them. */
export type EntryMember = {
  /** Their entry in this event, when there is one. */
  entry: { path: string; ref: string } | null;
  returned: boolean;
  status: string;
  values: EntryValues;
};

const oneDecimal = (value: unknown) => (value === null || value === undefined ? "" : String(Math.round(Number(value) * 10) / 10));

async function loadEntryMember(event: EntryEvent, userId: string): Promise<EntryMember | null> {
  const { data, error } = await createAdminClient()
    .from("members")
    .select(
      "status, review_returned_at, title_prefix, first_name, last_name, employee_code, association_member_code, phone, department, handicap, official_handicap_index, event_registrations(status, event_entries(ref, access_token))",
    )
    .eq("club_id", event.clubId)
    .eq("user_id", userId)
    .is("archived_at", null)
    .eq("event_registrations.event_id", event.id)
    .limit(1)
    .maybeSingle();
  stopOn("entry.member", error);
  if (!data) return null;
  const registrations = data.event_registrations as unknown as { event_entries: { access_token: string; ref: string } | null; status: string }[];
  const entry = registrations.find((row) => row.event_entries && !["cancelled", "no_show"].includes(row.status))?.event_entries;
  return {
    entry: entry ? { path: `/apply/entry/${entry.access_token}`, ref: entry.ref } : null,
    returned: Boolean(data.review_returned_at),
    status: data.status,
    values: {
      association_code: data.association_member_code ?? "",
      department: data.department ?? "",
      division: "",
      employee_code: data.employee_code?.trim() ?? "",
      first_name: data.first_name?.trim() ?? "",
      handicap: oneDecimal(data.official_handicap_index ?? data.handicap),
      last_name: data.last_name?.trim() ?? "",
      phone: data.phone ?? "",
      title_prefix: data.title_prefix ?? "",
    },
  };
}

/** The rest of the link page, in one round: places taken, the club's switch, where to pay, who is looking. */
export async function loadEntryPage(event: EntryEvent, userId: string | null) {
  const admin = createAdminClient();
  const [seats, module, settings, member] = await Promise.all([
    admin.from("event_registrations").select("id", { count: "exact", head: true }).eq("event_id", event.id).not("status", "in", "(cancelled,no_show,waitlist,draft)"),
    admin.rpc("club_module_enabled", { p_club_id: event.clubId, p_module: "events" }),
    event.slipWithEntry && event.fee > 0 ? loadPaymentSettings(admin, event.clubId) : null,
    userId ? loadEntryMember(event, userId) : null,
  ]);
  stopOn("entry.seats", seats.error);
  stopOn("entry.module", module.error);
  const taken = seats.count ?? 0;
  return {
    full: entryFull({ capacity: event.capacity, seats: taken }),
    member,
    moduleOn: module.data !== false,
    /** Where to send the money, when the slip comes with the form. Null: the entry's own page asks for it later. */
    payTo: hasReceiverAccount(settings) ? (settings as PaymentSettings) : null,
    seatsLeft: event.capacity ? Math.max(0, event.capacity - taken) : null,
  };
}

/** One entry on its own page. */
export type EntryRecord = {
  cardVerified: boolean;
  checkedIn: boolean;
  erased: boolean;
  event: EntryEvent;
  /** Its public page /events/<id> is there: not called off, not put away by staff. */
  eventPage: boolean;
  inPublishedDraw: boolean;
  /** Belongs to a member: code and name follow the club's record. */
  linked: boolean;
  payment: EntryPaymentState;
  /** Place in the waiting list, 1 = next. */
  queuePlace: number | null;
  ref: string;
  registrationId: string;
  registrationStatus: string;
  resultsPublished: boolean;
  reviewReason: string | null;
  reviewStatus: ReviewStatus;
  sentAt: string;
  /** Staff changed the announcement after this person acknowledged it. */
  termsChanged: boolean;
  values: EntryValues;
};

export const loadEntry = cache(async (token: string): Promise<EntryRecord | null> => {
  if (!UUID.test(token) || !hasSupabasePublicConfig()) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("event_entries")
    .select(
      `registration_id, ref, employee_code, title_prefix, first_name, last_name, phone, association_code, department, review_status, review_reason, terms_version, erased_at, created_at,
       event_registrations(status, division, declared_handicap, member_id, pairing_group_id, checked_in_at, created_at, payment_records(status, created_at), verified_scores(id)),
       events(${eventColumns}, archived_at, pairing_published_at, selection_enabled, selection_published_at, competitions(status))`,
    )
    .eq("access_token", token)
    .maybeSingle();
  stopOn("entry.load", error);
  if (!data) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- one-to-one relations; the client has no generated types
  const row = data as any;
  const registration = row.event_registrations;
  const event = row.events;
  const payments = (registration.payment_records as { created_at: string; status: string }[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const queue =
    registration.status === "waitlist"
      ? await admin.from("event_registrations").select("id", { count: "exact", head: true }).eq("event_id", event.id).eq("status", "waitlist").lte("created_at", registration.created_at)
      : null;
  stopOn("entry.queue", queue?.error);

  return {
    cardVerified: registration.verified_scores.length > 0,
    checkedIn: Boolean(registration.checked_in_at),
    erased: Boolean(row.erased_at),
    event: toEntryEvent(event),
    eventPage: !event.archived_at && PUBLIC_EVENT_STATUSES.includes(event.status),
    inPublishedDraw: Boolean(event.pairing_published_at && registration.pairing_group_id),
    linked: Boolean(registration.member_id),
    payment: entryPaymentState(payments.map((payment) => payment.status)),
    queuePlace: queue?.count || null,
    ref: row.ref,
    registrationId: row.registration_id,
    registrationStatus: registration.status,
    resultsPublished:
      Boolean(event.selection_enabled && event.selection_published_at) || [event.competitions].flat().some((competition: { status: string } | null) => competition?.status === "published"),
    reviewReason: row.review_reason,
    reviewStatus: row.review_status,
    sentAt: row.created_at,
    termsChanged: row.terms_version !== null && row.terms_version !== event.entry_terms_version,
    values: {
      association_code: row.association_code ?? "",
      department: row.department ?? "",
      division: registration.division ?? "",
      employee_code: row.employee_code,
      first_name: row.first_name,
      handicap: oneDecimal(registration.declared_handicap),
      last_name: row.last_name,
      phone: row.phone,
      title_prefix: row.title_prefix ?? "",
    },
  };
});
