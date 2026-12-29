"use server";

import type { SaveAnswer } from "@/components/live-scorer";
import { getSessionUser } from "@/lib/auth/session";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import type { GroupNow } from "@/lib/scoring/group-card";
import { loadMemberCards } from "@/lib/scoring/group-load";
import type { SaveInput, SaveStatus } from "@/lib/scoring/group-sync";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

// Group scoring on a phone: save one hole, hand in a card, confirm a card. The database functions
// check who may do it (who keeps score is chosen per competition) and when.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const saveStatuses = new Set<SaveStatus>(["closed", "invalid", "locked", "not-allowed", "not-found", "saved"]);

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function page(eventId: string, status: string, anchor = "") {
  const event = UUID.test(eventId) ? `event=${eventId}&` : "";
  return `/member/scoring?${event}status=${status}${anchor ? `#${anchor}` : ""}`;
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** The caller's group with this player as it is now; "closed": they may not keep score any more. */
async function groupOf(supabase: Client, registrationId: string): Promise<GroupNow | "closed" | null> {
  const { data, error } = await supabase.rpc("my_live_scoring");
  if (error) {
    logDbError("member.live_group", error);
    return null;
  }
  const mine = (data ?? []) as { event_id: string; event_registration_id: string }[];
  const eventId = mine.find((row) => row.event_registration_id === registrationId)?.event_id;
  return eventId ? loadMemberCards(mine.filter((row) => row.event_id === eventId).map((row) => row.event_registration_id)) : "closed";
}

/** What the others typed meanwhile, for a phone that comes back to the page. */
export async function loadLiveGroup(registrationId: string): Promise<GroupNow | SaveStatus | null> {
  if (!UUID.test(String(registrationId))) return null;
  if (!(await getSessionUser())) return "signed-out";
  return groupOf(await createClient(), registrationId);
}

/** Called from the phone after each tap (debounced); returns a status instead of redirecting. */
export async function saveLiveHole(input: SaveInput): Promise<SaveAnswer> {
  const { hole, pickup, registrationId, strokes } = input ?? {};
  if (!UUID.test(String(registrationId)) || !Number.isInteger(hole) || !(strokes === null || Number.isInteger(strokes))) return { status: "invalid" };
  if (!(await getSessionUser())) return { status: "signed-out" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_live_hole", { p_hole: hole, p_pickup: pickup === true, p_registration: registrationId, p_strokes: strokes });
  if (error) {
    logDbError("member.live_hole", error);
    return { status: "failed" };
  }
  const status = (data as { status?: SaveStatus } | null)?.status;
  const group = await groupOf(supabase, registrationId);
  return { group: group === "closed" ? null : group, status: status && saveStatuses.has(status) ? status : "failed" };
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
