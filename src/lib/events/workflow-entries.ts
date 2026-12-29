// The staff lists of an event (check-in desk, entries): finding a person by whatever is at hand,
// which pile an entry belongs to, and the words for its money. Pure: browser and server.

import { type AssociationResult, ENTRY_KEEP_DAYS, type ReviewStatus } from "@/lib/entries/labels";
import type { EntryPaymentState } from "@/lib/entries/state";
import { addDays } from "@/lib/membership/lifecycle";
import { normalizeQuery } from "@/lib/search/rank";
import type { StatusTone } from "@/lib/status";

/** Every word typed is found in the person's name, codes or numbers; a phone number with or without dashes. */
export function personMatches(typed: string, parts: (string | null | undefined)[]) {
  const text = normalizeQuery(parts.filter(Boolean).join(" "));
  const digits = parts.map((part) => (part ?? "").replace(/\D/g, "")).join(" ");
  return normalizeQuery(typed)
    .split(" ")
    .filter(Boolean)
    .every((word) => text.includes(word) || (/^[\d-]{3,}$/.test(word) && digits.includes(word.replace(/-/g, ""))));
}

export type EntryPile = "waiting" | "returned" | "approved" | "rejected" | "withdrawn";

/** The piles offered as filters; what was withdrawn or cancelled is found under "ทั้งหมด". */
export const entryPiles: { key: EntryPile; label: string }[] = [
  { key: "waiting", label: "รอตรวจ" },
  { key: "returned", label: "ส่งกลับ" },
  { key: "approved", label: "ผ่าน" },
  { key: "rejected", label: "ไม่รับ" },
];

export function entryPile({ review, status }: { review: ReviewStatus; status: string }): EntryPile {
  if (status === "cancelled") return review === "rejected" ? "rejected" : "withdrawn";
  // Out of the check altogether: confirmed, paying, checked in, did not come.
  if (status !== "pending_review" && status !== "waitlist") return "approved";
  return review === "returned" ? "returned" : review === "approved" ? "approved" : "waiting";
}

type Checked = { association: AssociationResult | null; review: ReviewStatus; status: string };

/** Matches the association in everything: "อนุมัติที่ข้อมูลตรงทั้งหมด" takes these without opening them. */
export function readyToApprove(entry: Checked) {
  return entry.association === "ok" && entryPile(entry) === "waiting";
}

/** May be ticked and approved with others. What differs from the association's record is opened and decided by itself. */
export function mayTick(entry: Checked) {
  return readyToApprove(entry) || (entry.association === "no_directory" && entryPile(entry) === "waiting");
}

/** First days (Thailand) on which entrants who are not members may be erased by staff, and have to be erased (by the nightly job where it runs). */
export function eraseDays(eventDate: string) {
  return { byStaff: addDays(eventDate, 8), due: addDays(eventDate, ENTRY_KEEP_DAYS + 1) };
}

const money: Record<EntryPaymentState, { label: string; tone: StatusTone }> = {
  approved: { label: "ยอดเงินผ่านแล้ว", tone: "success" },
  none: { label: "ยังไม่ส่งสลิป", tone: "neutral" },
  refunded: { label: "คืนเงินแล้ว", tone: "neutral" },
  rejected: { label: "สลิปไม่ผ่าน รอส่งใหม่", tone: "danger" },
  review: { label: "มีสลิปรอตรวจ", tone: "warning" },
};

/** The money of an entry in words, beside (never instead of) the check of the person. Null when there is nothing to say. */
export function moneyWords(payment: EntryPaymentState | null, { owes, stopped }: { /** entryOwesMoney() */ owes: boolean; /** cancelled or turned down */ stopped: boolean }) {
  if (!payment) return null;
  if (stopped) {
    if (payment === "approved" || payment === "review") return { label: "ต้องคืนเงิน", tone: "danger" as StatusTone };
    return payment === "refunded" ? money.refunded : null;
  }
  return payment === "none" && !owes ? null : money[payment];
}

/** Said before somebody who already sent money is turned down or cancelled. */
export function refundWarning(payment: EntryPaymentState | null) {
  return payment === "approved" || payment === "review" ? "ผู้สมัครส่งสลิปแล้ว ต้องคืนเงินให้ การเงินเห็นชื่อนี้ในรายการ “ต้องคืนเงิน”" : null;
}
