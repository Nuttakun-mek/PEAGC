import "server-only";

import { recordAudit } from "@/lib/audit";
import { eventOperationRoles, requireStaffClub } from "@/lib/auth/staff";
import { redirectAfterAction } from "@/lib/navigation";

/** The pages of one event in the staff area. */
export type EventAdminTab = "overview" | "entries" | "pairing" | "scoring" | "results" | "analysis";

/** Address of one of the event's staff pages: eventAdminPath(id, "pairing", "board-saved", "board"). */
export function eventAdminPath(eventId: string, tab: EventAdminTab, status?: string, anchor?: string) {
  const path = `/admin/events/${eventId}${tab === "overview" ? "" : `/${tab}`}`;
  return `${path}${status ? `?status=${encodeURIComponent(status)}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/** Ends a staff action: back to the page it came from, with the message for `status`. */
export function backToEvent(eventId: string, tab: EventAdminTab, status: string, anchor?: string): never {
  redirectAfterAction(eventAdminPath(eventId, tab, status, anchor));
}

/**
 * Guard of every event action: signed in, an event role (scoring passes its own list), and the event
 * belongs to that person's club. Leaves with a message otherwise.
 */
export async function requireEventStaff(eventId: string, tab: EventAdminTab = "overview", roles: string[] = eventOperationRoles) {
  if (!eventId) redirectAfterAction("/admin/events?status=missing-required");
  const staff = await requireStaffClub(roles, eventAdminPath(eventId, tab));
  const { data: event } = await staff.supabase
    .from("events")
    .select("id, club_id, name, member_price, status, event_date, tee_off_time, capacity, entry_mode, entry_divisions, course_id, course_tee_id")
    .eq("club_id", staff.clubId)
    .eq("id", eventId)
    .maybeSingle();
  if (!event) redirectAfterAction("/admin/events?status=missing-event");
  return { ...staff, event };
}

export type EventStaff = Awaited<ReturnType<typeof requireEventStaff>>;

/** One line in the audit log for an event action. */
export async function auditEvent(
  staff: EventStaff,
  action: string,
  entityType: string,
  entityId: string | null,
  data: { after?: unknown; before?: unknown; metadata?: Record<string, unknown> } = {},
) {
  await recordAudit(staff.supabase, {
    action,
    actorUserId: staff.userId,
    after: data.after,
    before: data.before,
    clubId: staff.clubId,
    entityId,
    entityType,
    metadata: { event_id: staff.event.id, source: "admin.event_ops", ...data.metadata },
  });
}
