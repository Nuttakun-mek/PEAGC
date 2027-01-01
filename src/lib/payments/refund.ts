/**
 * Money the club has to give back: a slip is in (being checked or accepted) for an entry that will
 * not take part. The entry was cancelled or turned down, the club called the event off, or the
 * person was still in the queue when the day had passed. Pure: the treasurer's list, the entrant's
 * own page and the filters all ask here.
 */
export function needsRefund(input: { entryStatus: string; eventDate: string; eventStatus: string; paymentStatus: string; today: string }) {
  if (input.paymentStatus !== "approved" && input.paymentStatus !== "review") return false;
  if (input.entryStatus === "cancelled" || input.eventStatus === "cancelled") return true;
  return input.entryStatus === "waitlist" && input.eventDate < input.today;
}
