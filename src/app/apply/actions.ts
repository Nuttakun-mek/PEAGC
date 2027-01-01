"use server";

import { redirect } from "next/navigation";

import { type EntryProblem, entryProblem, entryProblemFromDb } from "@/lib/entries/answer";
import { tidyEntryPhone, tidyEntryRef } from "@/lib/entries/input";
import { hh69IsBot } from "@/lib/hh69/bot";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Opens an entry by its number and phone. A wrong pair and a number that is locked after ten wrong
 * phones get the same answer, so nobody learns which half was right.
 */
export async function findEntry(formData: FormData): Promise<EntryProblem> {
  if (await hh69IsBot()) return entryProblem("entry-bot");
  const { data, error } = await createAdminClient().rpc("find_event_entry", {
    p_phone: tidyEntryPhone(formData.get("phone")),
    p_ref: tidyEntryRef(formData.get("ref")),
  });
  if (error) return entryProblemFromDb(error);
  if (!data) return entryProblem("entry-not-found");
  redirect(`/apply/entry/${data}`);
}
