"use server";

import type { FormAnswer } from "@/components/use-form-answer";
import type { SelectionSlots } from "@/lib/entries/labels";
import { loadAdminEvent } from "@/lib/events/admin-event";
import { computedCategories, isPrizeCategory, suggestPrizes } from "@/lib/events/prizes";
import { type SelectionChange, divisionPeople, isSelectionResult, selectionChanges, selectionRows } from "@/lib/events/selection";
import { loadSelection } from "@/lib/events/selection-load";
import { auditEvent, backToEvent, requireEventStaff } from "@/lib/events/staff";
import { redirectAfterAction } from "@/lib/navigation";
import { loadScoringData, verifiedPlayerInputs } from "@/lib/scoring/data";
import { computeLeaderboard } from "@/lib/scoring/engine";
import { classifyDbError, failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

import { resultsMessages } from "./messages";

const refuse = (status: string, field?: string): FormAnswer => ({ field, message: resultsMessages[status] ?? resultsMessages["selection-failed"] });

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function int(formData: FormData, key: string, fallback: number) {
  const parsed = Number.parseInt(text(formData, key), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Guard plus the event with its selection settings. */
async function selectionStaff(eventId: string) {
  const staff = await requireEventStaff(eventId, "results");
  const event = await loadAdminEvent(staff.clubId, eventId);
  if (!event) redirectAfterAction("/admin/events?status=missing-event");
  return { event, staff };
}

// ---------- choosing the athletes ----------

/** "" counts as 0; null = not a number of people. */
function places(formData: FormData, key: string) {
  const value = text(formData, key).replace(/[๐-๙]/g, (digit) => String("๐๑๒๓๔๕๖๗๘๙".indexOf(digit)));
  if (!value) return 0;
  return /^\d{1,3}$/.test(value) ? Number(value) : null;
}

/** Switches the selection on, or changes how many people each division takes. */
export async function saveSelectionPlaces(_previous: FormAnswer, formData: FormData): Promise<FormAnswer> {
  const eventId = text(formData, "eventId");
  const { event, staff } = await selectionStaff(eventId);
  const keys = event.divisions.length ? event.divisions : [""];
  const slots: SelectionSlots = {};
  for (const key of keys) {
    const main = places(formData, `main:${key}`);
    const reserve = places(formData, `reserve:${key}`);
    if (main === null) return refuse("selection-places-invalid", `main:${key}`);
    if (reserve === null) return refuse("selection-places-invalid", `reserve:${key}`);
    slots[key] = { main, reserve };
  }
  if (!Object.values(slots).some((slot) => slot.main)) return refuse("selection-places-none", `main:${keys[0]}`);

  const { data, error } = await staff.supabase.rpc("set_event_selection", { p_enabled: true, p_event: eventId, p_slots: slots });
  if (error) {
    logDbError("event_selection.settings", error);
    return refuse(failureStatus("selection-failed", error));
  }
  if (data !== "saved") return refuse(data === "invalid" ? "selection-places-invalid" : "selection-not-allowed");
  backToEvent(eventId, "results", event.selectionEnabled ? "selection-places-saved" : "selection-opened", "selection");
}

/** Off again: an announced list is taken back first, so switching on later never shows it unasked. */
export async function closeSelection(formData: FormData) {
  const eventId = text(formData, "eventId");
  const { event, staff } = await selectionStaff(eventId);
  if (event.selectionPublishedAt) {
    const { data, error } = await staff.supabase.rpc("publish_event_selection", { p_event: eventId, p_on: false });
    if (error || Number(data) < 0) {
      logDbError("event_selection.hide", error);
      backToEvent(eventId, "results", error ? failureStatus("selection-failed", error) : "selection-not-allowed", "selection");
    }
  }
  const { data, error } = await staff.supabase.rpc("set_event_selection", { p_enabled: false, p_event: eventId, p_slots: event.selectionSlots });
  if (error) logDbError("event_selection.close", error);
  if (error || data !== "saved") backToEvent(eventId, "results", error ? failureStatus("selection-failed", error) : "selection-not-allowed", "selection");
  backToEvent(eventId, "results", "selection-closed", "selection");
}

/** The hidden field "opened": what every line of the form showed when the page was opened. */
function openedWith(value: string): Record<string, SelectionChange | undefined> {
  try {
    return (JSON.parse(value) ?? {}) as Record<string, SelectionChange | undefined>;
  } catch {
    return {};
  }
}

/** Saves the choices; the numbers in the lists come from the ranking as it is now. */
export async function saveSelection(_previous: FormAnswer, formData: FormData): Promise<FormAnswer> {
  const eventId = text(formData, "eventId");
  const { event, staff } = await selectionStaff(eventId);
  if (!event.selectionEnabled) backToEvent(eventId, "results", "selection-closed", "selection");
  const data = await loadSelection(staff.supabase, staff.clubId, event);
  if (data.failed) return refuse("selection-failed");

  const posted = new Map<string, SelectionChange>();
  for (const person of data.divisions.flatMap(divisionPeople)) {
    if (!formData.has(`result-${person.id}`)) continue; // entered after the form was opened
    const chosen = text(formData, `result-${person.id}`);
    const result = isSelectionResult(chosen) ? chosen : null;
    const note = (result && text(formData, `note-${person.id}`)) || null;
    if (note && note.length > 200) return refuse("selection-note-long", `note-${person.id}`);
    if (anyCorruptedText([note])) return refuse("text-corrupted", `note-${person.id}`);
    posted.set(person.id, { note, result });
  }

  const rows = selectionRows(data.divisions, data.saved, selectionChanges(posted, openedWith(text(formData, "opened")), data.saved));
  if (!rows.length) backToEvent(eventId, "results", "selection-unchanged", "announce");
  const { data: written, error } = await staff.supabase.rpc("save_event_selections", { p_event: eventId, p_rows: rows });
  if (error) {
    logDbError("event_selection.save", error);
    return refuse(failureStatus("selection-failed", error));
  }
  if (Number(written) < 0) return refuse("selection-not-allowed");
  // On to the next step: the list to look through and the button that announces it.
  backToEvent(eventId, "results", event.selectionPublishedAt ? "selection-updated" : "selection-saved", "announce");
}

/**
 * Announces the list, or tells the members whose result changed since it was announced (the
 * database never sends the same text twice). People whose entry was cancelled after they were
 * chosen are taken off first, and the reserves are numbered again.
 */
export async function publishSelection(formData: FormData) {
  const eventId = text(formData, "eventId");
  const { event, staff } = await selectionStaff(eventId);
  if (!event.selectionEnabled) backToEvent(eventId, "results", "selection-closed", "selection");
  const data = await loadSelection(staff.supabase, staff.clubId, event);
  if (data.failed) backToEvent(eventId, "results", "selection-failed", "selection");
  const rows = selectionRows(data.divisions, data.saved);
  if (rows.length) {
    const { data: written, error } = await staff.supabase.rpc("save_event_selections", { p_event: eventId, p_rows: rows });
    if (error || Number(written) < 0) {
      logDbError("event_selection.tidy", error);
      backToEvent(eventId, "results", error ? failureStatus("selection-failed", error) : "selection-not-allowed", "selection");
    }
  }
  const { data: told, error } = await staff.supabase.rpc("publish_event_selection", { p_event: eventId, p_on: true });
  if (error) {
    logDbError("event_selection.publish", error);
    backToEvent(eventId, "results", failureStatus("selection-failed", error), "selection");
  }
  if (Number(told) === -2) backToEvent(eventId, "results", "selection-nobody", "selection");
  if (Number(told) < 0) backToEvent(eventId, "results", "selection-not-allowed", "selection");
  const again = Number(told) ? "selection-told" : "selection-told-nobody";
  backToEvent(eventId, "results", event.selectionPublishedAt ? again : "selection-published", "announce");
}

export async function hideSelection(formData: FormData) {
  const eventId = text(formData, "eventId");
  const { staff } = await selectionStaff(eventId);
  const { data, error } = await staff.supabase.rpc("publish_event_selection", { p_event: eventId, p_on: false });
  if (error) logDbError("event_selection.hide", error);
  if (error || Number(data) < 0) backToEvent(eventId, "results", error ? failureStatus("selection-failed", error) : "selection-not-allowed", "announce");
  backToEvent(eventId, "results", "selection-hidden", "announce");
}

// ---------- prizes ----------

function prizeErrorStatus(error: { code?: string | null; message?: string | null } | null) {
  if (!error) return "prize-failed";
  if ((error.message ?? "").includes("PRIZE_WINNER_MISMATCH")) return "prize-winner-mismatch";
  if (classifyDbError(error) === "duplicate") return "prize-duplicate";
  return failureStatus("prize-failed", error);
}

export async function savePrize(_previous: FormAnswer, formData: FormData): Promise<FormAnswer> {
  const eventId = text(formData, "eventId");
  const staff = await requireEventStaff(eventId, "results");
  const category = text(formData, "category");
  if (!isPrizeCategory(category)) return refuse("prize-invalid", "category");
  const chosen = text(formData, "registrationId");
  const typed = chosen === "other"; // "คนอื่น พิมพ์ชื่อเอง": the name comes from its own field
  const registrationId = typed ? null : chosen || null;
  const guestName = typed ? text(formData, "guestName") || null : null;
  if (!registrationId && !guestName) return refuse("prize-no-winner", typed ? "guestName" : "registrationId");
  const flight = text(formData, "flight") || null;
  if (category === "flight_winner" && !flight) return refuse("prize-no-flight", "flight");
  const label = text(formData, "label") || null;
  const note = text(formData, "note") || null;
  if (anyCorruptedText([guestName, label, note, flight])) return refuse("text-corrupted");

  const payload = {
    category,
    club_id: staff.clubId,
    created_by: staff.userId,
    event_id: eventId,
    event_registration_id: registrationId,
    flight: category === "flight_winner" ? flight : null,
    guest_name: guestName,
    label,
    note,
    rank: Math.min(20, Math.max(1, int(formData, "rank", 1))),
    source: "manual",
    updated_by: staff.userId,
  };
  const { data, error } = await staff.supabase.from("event_prizes").insert(payload).select("id").single();
  if (error || !data) {
    logDbError("event_prizes.insert", error);
    const status = prizeErrorStatus(error);
    return refuse(status, status === "prize-duplicate" ? "rank" : undefined);
  }
  await auditEvent(staff, "event_prize.created", "event_prizes", data.id, { after: payload });
  backToEvent(eventId, "results", "prize-saved", "prizes");
}

export async function deletePrize(formData: FormData) {
  const eventId = text(formData, "eventId");
  const prizeId = text(formData, "prizeId");
  const staff = await requireEventStaff(eventId, "results");
  const { data, error } = await staff.supabase
    .from("event_prizes")
    .delete()
    .eq("event_id", eventId)
    .eq("id", prizeId)
    .select("id, category, rank, member_id, guest_name, label, flight");
  if (error || !data?.length) {
    logDbError("event_prizes.delete", error);
    backToEvent(eventId, "results", failureStatus("prize-failed", error), "prizes");
  }
  await auditEvent(staff, "event_prize.deleted", "event_prizes", prizeId, { before: data[0] });
  backToEvent(eventId, "results", "prize-deleted", "prizes");
}

/** Fills best gross / net / stableford / flight winners from the confirmed cards. */
export async function applySuggestedPrizes(formData: FormData) {
  const eventId = text(formData, "eventId");
  const staff = await requireEventStaff(eventId, "results");
  const topN = Math.min(10, Math.max(1, int(formData, "topN", 1)));
  const oneWin = text(formData, "oneWin") === "on";

  const data = await loadScoringData(staff.supabase, staff.clubId, eventId);
  if (!data.competition || !data.rules) backToEvent(eventId, "results", "prize-no-competition", "prizes");
  const board = computeLeaderboard(data.rules, verifiedPlayerInputs(data));
  const suggestions = suggestPrizes(board, data.rules, { oneWinPerPlayer: oneWin, topN });
  if (!suggestions.length) backToEvent(eventId, "results", "prize-nothing-verified", "prizes");

  const { data: existing, error: loadError } = await staff.supabase
    .from("event_prizes")
    .select("id, category, rank, flight, label, source")
    .eq("event_id", eventId);
  if (loadError) {
    logDbError("event_prizes.load", loadError);
    backToEvent(eventId, "results", failureStatus("prize-failed", loadError), "prizes");
  }
  // Replace earlier suggestions; never touch prizes typed in by staff.
  const { error: clearError } = await staff.supabase
    .from("event_prizes")
    .delete()
    .eq("event_id", eventId)
    .eq("source", "leaderboard")
    .in("category", computedCategories);
  if (clearError) backToEvent(eventId, "results", failureStatus("prize-failed", clearError), "prizes");

  const manualKeys = new Set(
    (existing ?? [])
      .filter((row) => row.source === "manual")
      .map((row) => `${row.category}|${row.flight ?? ""}|${row.label ?? ""}|${row.rank}`),
  );
  const rows = suggestions
    .filter((item) => !manualKeys.has(`${item.category}|${item.flight ?? ""}||${item.rank}`))
    .map((item) => ({
      category: item.category,
      club_id: staff.clubId,
      created_by: staff.userId,
      event_id: eventId,
      event_registration_id: item.registrationId,
      flight: item.flight,
      note: item.value === null ? null : `สกอร์ ${item.value}`,
      rank: item.rank,
      source: "leaderboard",
      updated_by: staff.userId,
    }));
  if (rows.length) {
    const { error } = await staff.supabase.from("event_prizes").insert(rows);
    if (error) {
      logDbError("event_prizes.suggest", error);
      backToEvent(eventId, "results", prizeErrorStatus(error), "prizes");
    }
  }
  await auditEvent(staff, "event_prize.suggested", "events", eventId, { after: { count: rows.length, one_win: oneWin, top_n: topN } });
  backToEvent(eventId, "results", "prizes-suggested", "prizes");
}
