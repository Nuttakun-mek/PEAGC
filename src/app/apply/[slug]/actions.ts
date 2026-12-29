"use server";

import { getSessionUser } from "@/lib/auth/session";
import { type EntrySendAnswer, entryFieldsProblem, entryProblem, entryProblemFromDb } from "@/lib/entries/answer";
import { type EntryValues, checkEntryValues, readEntryValues } from "@/lib/entries/input";
import { loadEntryEvent } from "@/lib/entries/load";
import { checkEntrySlip, storeEntrySlip } from "@/lib/entries/pay";
import { hh69IsBot } from "@/lib/hh69/bot";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyCorruptedText } from "@/lib/text-integrity";

const sent = (entry: { ref: string; token: string }, status: string): EntrySendAnswer => ({ ok: true, path: `/apply/entry/${entry.token}?status=${status}`, ref: entry.ref });

/** The answer to a first press can get lost on a weak signal: the same details again open that entry. */
async function sentBefore(eventId: string, values: EntryValues) {
  const { data } = await createAdminClient().rpc("find_sent_entry", { p_entry: values, p_event: eventId });
  return data ? sent(data as { ref: string; token: string }, "entry-sent") : null;
}

/**
 * "ส่งใบสมัคร", the one request of the form. The fields and the slip are checked before anything is
 * written, so nobody is left with half an entry. Who enters comes from the session, never from the form.
 */
export async function sendEntry(slug: string, formData: FormData): Promise<EntrySendAnswer> {
  if (await hh69IsBot()) return entryProblem("entry-bot");
  const event = await loadEntryEvent(slug);
  if (!event || event.entryMode === "member") return entryProblemFromDb({ message: "EVENT_NOT_FOUND" });

  const asMember = formData.get("self") === "1";
  const user = asMember ? await getSessionUser().catch(() => null) : null;
  if (asMember && !user) return entryProblem("entry-signed-out", { help: "sign-in" });

  const values = readEntryValues(formData);
  if (anyCorruptedText(Object.values(values))) return entryProblem("text-corrupted");
  const wrong = entryFieldsProblem(checkEntryValues(values, event));
  if (wrong) return wrong;

  // No slip in the form: the event has no fee, takes the money later, or was full when the page opened.
  const slip = formData.has("slip") ? await checkEntrySlip(formData, event) : null;
  if (slip && !slip.ok) return (await sentBefore(event.id, values)) ?? { errors: { [slip.field]: slip.message }, message: slip.message, ok: false };

  const { data, error } = await createAdminClient().rpc("submit_event_entry", {
    p_entry: { ...values, terms_version: String(formData.get("terms_version") ?? "") },
    p_event: event.id,
    p_user: user?.id ?? null,
  });
  if (error) return (error.message === "ALREADY_REGISTERED" ? await sentBefore(event.id, values) : null) ?? entryProblemFromDb(error);

  const entry = data as { ref: string; registration_id: string; status: string; token: string };
  const stored = slip ? await storeEntrySlip(slip.slip, { registrationId: entry.registration_id }) : null;
  const status = stored && !stored.ok ? "entry-sent-no-slip" : stored && entry.status === "waitlist" ? "entry-sent-queue" : "entry-sent";
  return sent(entry, status);
}
