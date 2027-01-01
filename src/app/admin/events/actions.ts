"use server";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import { parseSelectionSlots, usesEntryForm } from "@/lib/entries/labels";
import { backToEvent, eventAdminPath } from "@/lib/events/staff";
import { type EventErrors, eventAdminRoles, readEventForm, renameSlots, renamedDivisions, slugTakenMessage, targetFields } from "@/lib/events/workflow-setup";
import { eventStatusOptions } from "@/lib/labels";
import { redirectAfterAction } from "@/lib/navigation";
import { hasReceiverAccount, loadPaymentSettings } from "@/lib/payments/settings";
import { classifyDbError, dbFailureMessages, failureStatus, logDbError } from "@/lib/supabase/errors";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

/** Keep the suggestion lists a sensible size; typing still filters them. */
const MAX_NAMES = 1000;

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

export type EventSaveState = { attempt: number; errors: EventErrors; message: string | null };

/**
 * Creates an event, or saves the settings of `eventId`, and goes to its own page. A refusal answers
 * in place, with a message per field, so nothing typed is lost.
 */
export async function saveEvent(previous: EventSaveState, formData: FormData): Promise<EventSaveState> {
  const refuse = (message: string, errors: EventErrors = {}): EventSaveState => ({ attempt: previous.attempt + 1, errors, message });
  const eventId = text(formData, "eventId");
  const { clubId, supabase, userId } = await requireStaffClub(eventAdminRoles, "/admin/events");
  const [{ data: before }, settings] = await Promise.all([
    eventId ? supabase.from("events").select("*").eq("club_id", clubId).eq("id", eventId).maybeSingle() : { data: null },
    loadPaymentSettings(supabase, clubId),
  ]);
  if (eventId && !before) return refuse("ไม่พบกิจกรรมนี้ หรือบัญชีนี้ไม่มีสิทธิ์แก้ไข");

  const { columns, divisions, errors } = readEventForm(formData, { canTakeMoney: hasReceiverAccount(settings), open: before?.status === "open" });
  if (Object.keys(errors).length) return refuse("ยังไม่ได้บันทึก แก้ช่องที่มีข้อความสีแดงแล้วกดอีกครั้ง", errors);

  // People move along when their division gets another name. They are read before anything changes,
  // so two names can also be swapped.
  const renamed = before && divisions ? renamedDivisions(divisions) : [];
  if (renamed.length) columns.selection_slots = renameSlots(parseSelectionSlots(before.selection_slots), renamed);
  const moves = await Promise.all(
    renamed.map(async ({ from, to }) => {
      const { data } = await supabase.from("event_registrations").select("id").eq("event_id", eventId).eq("division", from);
      return { ids: (data ?? []).map((row) => row.id as string), to };
    }),
  );

  const row = { ...columns, updated_by: userId };
  // Read the row back: an update that matches nothing (or is filtered out by RLS) returns no error.
  const { data: saved, error } = before
    ? await supabase.from("events").update(row).eq("club_id", clubId).eq("id", eventId).select("id").maybeSingle()
    : await supabase.from("events").insert({ ...row, club_id: clubId, created_by: userId, owner_user_id: userId, status: "draft" }).select("id").single();
  // The link name is the only thing on an event that has to be unique.
  if (classifyDbError(error) === "duplicate") return refuse(slugTakenMessage, { entrySlug: slugTakenMessage });
  if (error || !saved) {
    logDbError("events.save", error);
    return refuse(dbFailureMessages[failureStatus("", error)] ?? "ยังไม่ได้บันทึก ลองอีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ");
  }

  let moved = true;
  for (const { ids, to } of moves) {
    for (let start = 0; start < ids.length; start += 100) {
      const { error: moveError } = await supabase.from("event_registrations").update({ division: to, updated_by: userId }).in("id", ids.slice(start, start + 100));
      logDbError("events.rename_division", moveError);
      if (moveError) moved = false;
    }
  }

  await recordAudit(supabase, {
    action: before ? "event.updated" : "event.created",
    actorUserId: userId,
    after: columns,
    before,
    clubId,
    entityId: saved.id,
    entityType: "events",
    metadata: { source: "admin.events" },
  });
  redirectAfterAction(eventAdminPath(saved.id, "overview", !before ? "created" : moved ? "updated" : "division-failed"));
}

/** One press on the event's page: open, close, finish, cancel, archive or bring back. `openNow` also drops an opening time that has not come yet. */
export async function setEventStatus(formData: FormData) {
  const eventId = text(formData, "eventId");
  const status = text(formData, "status");
  const { clubId, supabase, userId } = await requireStaffClub(eventAdminRoles, "/admin/events");
  const { data: before } = await supabase
    .from("events")
    .select("id, status, archived_at, entry_mode, entry_slug, entry_open_at, entry_close_at, member_price")
    .eq("club_id", clubId)
    .eq("id", eventId)
    .maybeSingle();
  if (!before || !(eventStatusOptions as readonly string[]).includes(status)) redirectAfterAction("/admin/events?status=update-not-found");

  // `archived_at` is what hides an event from every list; keep it in step with the status.
  const changes: Record<string, unknown> = { archived_at: status === "archived" ? (before.archived_at ?? new Date().toISOString()) : null, status };
  if (status === "open" && usesEntryForm(before.entry_mode)) {
    if (!before.entry_slug) backToEvent(eventId, "overview", "event-link-required");
    // Entrants would have nowhere to send the money.
    if (Number(before.member_price) > 0 && !hasReceiverAccount(await loadPaymentSettings(supabase, clubId))) backToEvent(eventId, "overview", "event-account-required");
    const now = new Date();
    // A closing time that has passed would keep the form shut.
    if (before.entry_close_at && new Date(before.entry_close_at) <= now) changes.entry_close_at = null;
    if (text(formData, "openNow") && before.entry_open_at && new Date(before.entry_open_at) > now) changes.entry_open_at = null;
  }

  const { data: saved, error } = await supabase.from("events").update({ ...changes, updated_by: userId }).eq("club_id", clubId).eq("id", eventId).select("status").maybeSingle();
  if (error || saved?.status !== status) {
    logDbError("events.set_status", error);
    backToEvent(eventId, "overview", error ? failureStatus("update-failed", error) : "update-not-saved");
  }

  await recordAudit(supabase, {
    action: "event.status_changed",
    actorUserId: userId,
    after: changes,
    before: Object.fromEntries(Object.keys(changes).map((key) => [key, before[key as keyof typeof before]])),
    clubId,
    entityId: eventId,
    entityType: "events",
    metadata: { source: "admin.events" },
  });
  if (status === "archived") redirectAfterAction("/admin/events?status=event-archived");
  if (before.status === "archived") backToEvent(eventId, "overview", "event-restored");
  backToEvent(eventId, "overview", status === "open" ? "signup-opened" : status === "closed" ? "signup-stopped" : "event-status-changed");
}

/** Names from the association directory for the eligibility boxes; read only when somebody opens that part. */
export async function loadTargetNames(): Promise<Record<string, string[]>> {
  const { clubId, supabase } = await requireStaffClub(eventAdminRoles, "/admin/events");
  const { data } = await fetchAllRows<Record<string, string | null>>(
    (from, to) =>
      supabase
        .from("employee_directory")
        .select(targetFields.map((target) => target.column).join(", "))
        .eq("club_id", clubId)
        .is("archived_at", null)
        .order("id")
        .range(from, to) as never,
    { maxRows: 20_000 },
  );
  return Object.fromEntries(
    targetFields.map(({ column }) => [
      column,
      [...new Set((data ?? []).map((row) => row[column]?.trim() ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "th")).slice(0, MAX_NAMES),
    ]),
  );
}
