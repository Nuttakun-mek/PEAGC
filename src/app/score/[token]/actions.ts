"use server";

import type { LinkAnswer, SaveAnswer } from "@/components/live-scorer";
import type { GroupNow } from "@/lib/scoring/group-card";
import { loadLinkGroup } from "@/lib/scoring/group-load";
import type { SaveInput, SaveStatus, Who } from "@/lib/scoring/group-sync";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

// What the page of a group's QR asks the server. Nobody is signed in: the link is the key, and the
// database functions check the day, the group, who is typing and the phone digits. Every answer
// carries the group's cards as they are now, so a phone also gets what others typed. The token and
// the digits are never logged.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Who is typing, or nobody: the database then answers "who" where it matters. */
function scorerArgs(who: Who | undefined) {
  if (!who || !UUID.test(String(who.registrationId)) || !/^\d{4}$/.test(String(who.pin))) return {};
  return { p_pin: who.pin, p_scorer: who.registrationId };
}

/** Calls one of the link functions; their answer is a status text or an object with one. */
async function call(name: string, token: string, args: Record<string, unknown>) {
  if (!UUID.test(String(token))) return { status: "not-found" };
  const { data, error } = await createAdminClient().rpc(name, { p_token: token, ...args });
  if (error) {
    logDbError(name, error);
    return { status: "failed" };
  }
  return (typeof data === "string" ? { status: data } : data) as { status: string; waiting?: number };
}

/** The status with the group as it is now. A step that worked still counts when reading back fails. */
async function answer(token: string, status: string): Promise<LinkAnswer> {
  const group = await loadLinkGroup(token).catch(() => undefined);
  // No such link any more: staff made a new one, and the phone keeps its holes for that page.
  return group === null ? { group: null, status: "replaced" } : { group: group ?? null, status };
}

export async function loadGroupCards(token: string): Promise<GroupNow | SaveStatus | null> {
  const { group, status } = await answer(token, "failed");
  return group ?? (status === "replaced" ? status : null);
}

export async function saveGroupHole(token: string, input: SaveInput): Promise<SaveAnswer> {
  const { hole, pickup, registrationId, strokes, who } = input ?? {};
  if (!UUID.test(String(registrationId)) || !Number.isInteger(hole) || !(strokes === null || Number.isInteger(strokes))) return { status: "invalid" };
  const { status } = await call("link_save_hole", token, {
    p_hole: hole,
    p_pickup: pickup === true,
    p_registration: registrationId,
    p_strokes: strokes,
    ...scorerArgs(who),
  });
  return (await answer(token, status)) as SaveAnswer;
}

/** One card after the other, stopping at the first refusal: wrong digits count once, not per card. */
export async function handInGroupCards(token: string, registrationIds: string[], who?: Who): Promise<LinkAnswer> {
  let status = "not-found";
  for (const registrationId of registrationIds.filter((id) => UUID.test(String(id))).slice(0, 8)) {
    ({ status } = await call("link_submit_card", token, { p_registration: registrationId, ...scorerArgs(who) }));
    if (status !== "submitted" && status !== "unchanged") break;
  }
  return answer(token, status);
}

/** "It is me who types", checked once before the phone remembers it. */
export async function checkGroupScorer(token: string, who: Who): Promise<LinkAnswer> {
  const args = scorerArgs(who);
  const { status } = args.p_scorer ? await call("link_scorer_check", token, args) : { status: "wrong-pin" };
  return answer(token, status);
}

/** One signature: the signer's own card, and the others' as a witness. */
export async function signGroupCards(token: string, who: Who): Promise<LinkAnswer> {
  const { p_pin, p_scorer } = scorerArgs(who);
  const { status, waiting } = p_scorer ? await call("sign_group_cards", token, { p_pin, p_signer: p_scorer }) : { status: "wrong-pin", waiting: 0 };
  // "locked" is about the digits here; for a card it means confirmed.
  return { ...(await answer(token, status === "locked" ? "pin-locked" : status)), waiting };
}
