"use server";

import { type EntryProblem, entryProblem, entryProblemFromDb } from "@/lib/entries/answer";
import { readEntryValues } from "@/lib/entries/input";
import { redirectAfterAction } from "@/lib/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyCorruptedText } from "@/lib/text-integrity";

// The entrant's own page. The link is the key to one entry, so nobody signs in here; the database
// decides what this entry still allows. Both actions answer only when they refuse.

/** The entry that staff sent back, corrected. */
export async function correctEntry(token: string, formData: FormData): Promise<EntryProblem> {
  const values = readEntryValues(formData);
  if (anyCorruptedText(Object.values(values))) return entryProblem("text-corrupted");
  const { data, error } = await createAdminClient().rpc("resubmit_event_entry", { p_entry: values, p_token: token });
  if (error) return entryProblemFromDb(error);
  if (data !== "saved") return entryProblem("entry-not-editable");
  redirectAfterAction(`/apply/entry/${token}?status=entry-resubmitted`);
}

export async function withdrawEntry(token: string): Promise<EntryProblem> {
  const { data, error } = await createAdminClient().rpc("withdraw_event_entry", { p_token: token });
  if (error) return entryProblemFromDb(error);
  if (data !== "withdrawn") return entryProblem(data === "closed" ? "entry-withdraw-paid" : "entry-not-found");
  redirectAfterAction(`/apply/entry/${token}?status=entry-withdrawn`);
}
