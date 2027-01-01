import "server-only";

import { cache } from "react";

import { type EntryMode, type SelectionSlots, isEntryMode, parseSelectionSlots } from "@/lib/entries/labels";
import { createClient } from "@/lib/supabase/server";
import { logDbError } from "@/lib/supabase/errors";

/** One event as every staff page of it needs it: header, tabs, and the settings of each step. */
export type AdminEvent = {
  archivedAt: string | null;
  /** Where entrants look up their association member number (shown next to that field). */
  associationLookupLabel: string | null;
  associationLookupUrl: string | null;
  capacity: number | null;
  competition: { id: string; publishedAt: string | null; status: string } | null;
  courseId: string | null;
  courseTeeId: string | null;
  /** {"หญิง": "<tee id>"} */
  divisionTees: Record<string, string>;
  divisions: string[];
  entryCloseAt: string | null;
  entryMode: EntryMode;
  entryOpenAt: string | null;
  entrySlug: string | null;
  /** The announcement entrants acknowledge; the version goes up by itself when the text changes. */
  entryTerms: string | null;
  /** They have to scroll to its end before they can tick "รับทราบ". */
  entryTermsScroll: boolean;
  entryTermsVersion: number;
  eventDate: string;
  eventType: string;
  guestPrice: number;
  id: string;
  /** Everybody who enters on the form pays this; member_price on one-press events. */
  memberPrice: number;
  name: string;
  pairingPublishedAt: string | null;
  requireAssociation: boolean;
  requireClubMember: boolean;
  selectionEnabled: boolean;
  selectionPublishedAt: string | null;
  selectionSlots: SelectionSlots;
  /** The slip is attached on the form; off = entrants pay after the check. */
  slipWithEntry: boolean;
  status: string;
  teeOffTime: string | null;
  venue: string | null;
  /** Entries staff still have to check. */
  waitingReview: number;
};

/** Null when the event is not in this club. Memoised: the page and the header share one read. */
export const loadAdminEvent = cache(async (clubId: string, eventId: string): Promise<AdminEvent | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return null;
  const supabase = await createClient();
  const [{ data: event, error }, { data: competition }, { count }] = await Promise.all([
    supabase
      .from("events")
      .select(
        "id, name, event_type, status, archived_at, venue, event_date, tee_off_time, capacity, member_price, guest_price, course_id, course_tee_id, entry_mode, entry_slug, entry_open_at, entry_close_at, entry_divisions, entry_terms, entry_terms_version, entry_terms_scroll, slip_with_entry, association_lookup_url, association_lookup_label, require_association, require_club_member, division_tees, pairing_published_at, selection_enabled, selection_slots, selection_published_at",
      )
      .eq("club_id", clubId)
      .eq("id", eventId)
      .maybeSingle(),
    supabase.from("competitions").select("id, status, published_at").eq("club_id", clubId).eq("event_id", eventId).maybeSingle(),
    // entries sent back to the entrant are not waiting for staff
    supabase
      .from("event_entries")
      .select("registration_id, event_registrations!inner(status)", { count: "exact", head: true })
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .eq("review_status", "waiting")
      .in("event_registrations.status", ["pending_review", "waitlist"]),
  ]);
  if (error) logDbError("admin.event", error);
  if (!event) return null;
  return {
    archivedAt: event.archived_at,
    associationLookupLabel: event.association_lookup_label,
    associationLookupUrl: event.association_lookup_url,
    capacity: event.capacity,
    competition: competition ? { id: competition.id, publishedAt: competition.published_at, status: competition.status } : null,
    courseId: event.course_id,
    courseTeeId: event.course_tee_id,
    divisionTees: (event.division_tees ?? {}) as Record<string, string>,
    divisions: event.entry_divisions ?? [],
    entryCloseAt: event.entry_close_at,
    entryMode: isEntryMode(event.entry_mode) ? event.entry_mode : "member",
    entryOpenAt: event.entry_open_at,
    entrySlug: event.entry_slug,
    entryTerms: event.entry_terms,
    entryTermsScroll: event.entry_terms_scroll,
    entryTermsVersion: event.entry_terms_version,
    eventDate: event.event_date,
    eventType: event.event_type,
    guestPrice: Number(event.guest_price ?? 0),
    id: event.id,
    memberPrice: Number(event.member_price ?? 0),
    name: event.name,
    pairingPublishedAt: event.pairing_published_at,
    requireAssociation: event.require_association,
    requireClubMember: event.require_club_member,
    selectionEnabled: event.selection_enabled,
    selectionPublishedAt: event.selection_published_at,
    selectionSlots: parseSelectionSlots(event.selection_slots),
    slipWithEntry: event.slip_with_entry,
    status: event.status,
    teeOffTime: event.tee_off_time,
    venue: event.venue,
    waitingReview: count ?? 0,
  };
});
