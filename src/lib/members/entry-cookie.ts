import "server-only";

import { cookies } from "next/headers";

import { loadEntry } from "@/lib/entries/load";

/**
 * Somebody who entered a competition without an account joins the club: their membership form
 * starts with what they wrote on the entry. The cookie holds only the key of that entry, which
 * whoever opened its page already has. Not limited to /profile: right after signing up or in,
 * that page is rendered with the cookies the browser sent to /login.
 */
export const ENTRY_COOKIE = "peagc_entry";

/** The entry to start from. Null without one, and once it belongs to a member or its data is erased. */
export async function loadCarriedEntry() {
  const token = (await cookies()).get(ENTRY_COOKIE)?.value;
  // The form works without it, so a failed read (already logged) does not stop the page.
  const entry = token ? await loadEntry(token).catch(() => null) : null;
  return entry && !entry.linked && !entry.erased ? entry : null;
}
