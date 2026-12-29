// The draw as players see it: the public start list and the group on somebody's own page. Pure: the
// search box runs it in the browser.

import { usesEntryForm } from "@/lib/entries/labels";

export type StartGroup = {
  no: number;
  /** Short names only: "สมชาย จ. (ชาย)". */
  players: { division: string | null; name: string }[];
  startHole: number;
  /** "07:08"; null = no time yet. */
  teeTime: string | null;
};

/** Playing order: time (groups without one last), then starting hole, then number. */
export function byStart(a: Omit<StartGroup, "players">, b: Omit<StartGroup, "players">) {
  return (a.teeTime ?? "99").localeCompare(b.teeTime ?? "99") || a.startHole - b.startHole || a.no - b.no;
}

/**
 * People look for themselves by part of their name or nickname, or type the full name while the list
 * only has the first letter of the surname ("สมชาย ใจดี" is "สมชาย จ." there, see publicPlayerName).
 */
export function matchesShortName(shortName: string, query: string) {
  const name = shortName.toLowerCase();
  const [first, ...rest] = query.trim().toLowerCase().split(/\s+/);
  const surname = rest.join("");
  if (!surname) return name.includes(first);
  return name.startsWith(`${first} ${surname.match(/[^เ-ไ]/u)?.[0] ?? ""}`);
}

/**
 * What people see of the draw on their own page; null = nothing. Events with a sign-up form wait until
 * staff publish it. Where people sign up with one press their group shows as soon as staff set it, as on
 * the member page. A group stays in their history when the event is archived.
 */
export function ownGroupView(event: { entryMode: string; eventDate: string; published: boolean; status: string }, hasGroup: boolean, today: string) {
  if (["cancelled", "draft"].includes(event.status)) return null;
  const upcoming = ["closed", "open"].includes(event.status) && event.eventDate >= today;
  // "You have no group" is only worth saying while staff can still do something about it.
  const shown = hasGroup ? event.published || !usesEntryForm(event.entryMode) : event.published && upcoming;
  return shown ? { /** The public list of all groups is open. */ list: event.published && event.status !== "archived", upcoming } : null;
}
