"use server";

import { getSessionUser } from "@/lib/auth/session";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

// Group scoring on a phone: save one hole, hand in a card, confirm a card. The database functions
// check who may do it (the player, their pairing group or scoring staff) and when.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LiveSaveStatus = "closed" | "failed" | "invalid" | "locked" | "not-allowed" | "not-found" | "saved" | "signed-out";

const saveStatuses = new Set<LiveSaveStatus>(["closed", "invalid", "locked", "not-allowed", "not-found", "saved"]);

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function page(eventId: string, status: string, anchor = "") {
  const event = UUID.test(eventId) ? `event=${eventId}&` : "";
  return `/member/scoring?${event}status=${status}${anchor ? `#${anchor}` : ""}`;
}

/** Called from the phone after each tap (debounced); returns a status instead of redirecting. */
export async function saveLiveHole(input: { hole: number; pickup: boolean; registrationId: string; strokes: number | null }): Promise<{ status: LiveSaveStatus }> {
  const hole = Number(input?.hole);
  const strokes = input?.strokes === null ? null : Number(input?.strokes);
  if (!UUID.test(String(input?.registrationId ?? "")) || !Number.isInteger(hole) || (strokes !== null && !Number.isInteger(strokes))) {
    return { status: "invalid" };
  }
  const user = await getSessionUser();
  if (!user) return { status: "signed-out" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_live_hole", {
    p_hole: hole,
    p_pickup: Boolean(input.pickup),
    p_registration: input.registrationId,
    p_strokes: strokes,
  });
  if (error) {
    logDbError("member.live_hole", error);
    return { status: "failed" };
  }
  const status = (data as { status?: string } | null)?.status as LiveSaveStatus | undefined;
  return { status: status && saveStatuses.has(status) ? status : "failed" };
}

export async function submitLiveCard(formData: FormData) {
  const eventId = str(formData, "eventId");
  const registrationId = str(formData, "registrationId");
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/member/scoring");
  if (!UUID.test(registrationId)) redirect(page(eventId, "live-invalid"));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_live_card", { p_registration: registrationId });
  if (error) {
    logDbError("member.live_submit", error);
    redirect(page(eventId, "live-submit-failed", `card-${registrationId}`));
  }
  const status = (data as { status?: string } | null)?.status ?? "failed";
  const known = ["submitted", "unchanged", "incomplete", "closed", "locked", "not-allowed", "not-found"];
  redirect(page(eventId, `live-${known.includes(status) ? status : "submit-failed"}`, `card-${registrationId}`));
}

const confirmStatus: Record<string, string> = {
  COMPETITION_LOCKED: "live-closed",
  ENTRY_SUPERSEDED: "live-superseded",
  NOT_ALLOWED: "live-confirm-denied",
  PLAYER_NOT_CONFIRMED: "live-player-first",
};

export async function confirmLiveCard(formData: FormData) {
  const eventId = str(formData, "eventId");
  const entryId = str(formData, "entryId");
  const registrationId = str(formData, "registrationId");
  const role = str(formData, "role") === "marker" ? "marker" : "player";
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/member/scoring");
  if (!UUID.test(entryId)) redirect(page(eventId, "live-invalid"));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_score_entry", { p_entry_id: entryId, p_role: role });
  const anchor = UUID.test(registrationId) ? `card-${registrationId}` : "";
  if (error) {
    logDbError("member.live_confirm", error);
    const code = (error.message ?? "").match(/[A-Z_]{6,}/)?.[0];
    redirect(page(eventId, (code && confirmStatus[code]) || "live-confirm-failed", anchor));
  }
  const verified = Boolean((data as { verified?: boolean } | null)?.verified);
  redirect(page(eventId, verified ? "live-verified" : role === "player" ? "live-player-confirmed" : "live-marker-confirmed", anchor));
}
