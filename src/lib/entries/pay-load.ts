import "server-only";

import { isUuid } from "@/lib/lessons/admin";
import { bangkokToday } from "@/lib/membership/lifecycle";
import { logPaymentError } from "@/lib/payments/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";

import { entryPay } from "./pay-state";

export type EntryPayment = {
  amount: number | string;
  created_at: string;
  id: string;
  payer_name: string | null;
  status: string;
  transferred_at: string | null;
  verification: unknown;
};

type Row = {
  event_registrations: { payment_records: EntryPayment[]; status: string };
  events: { club_id: string; event_date: string; id: string; member_price: number | string; name: string; slip_with_entry: boolean; status: string };
  first_name: string;
  last_name: string;
  ref: string;
  registration_id: string;
  review_status: string;
};

/**
 * One entry and its money, opened by the entrant's own link: there is no sign-in on that page, so
 * the token is the key and the service role reads. Null for an unknown link. Never log the token.
 */
export async function loadEntryPay(token: string) {
  if (!isUuid(token) || !hasSupabasePublicConfig()) return null;
  const { data, error } = await createAdminClient()
    .from("event_entries")
    .select(
      `registration_id, ref, first_name, last_name, review_status,
       event_registrations!inner(status, payment_records(id, status, amount, payer_name, transferred_at, verification, created_at)),
       events!inner(id, club_id, name, status, event_date, member_price, slip_with_entry)`,
    )
    .eq("access_token", token)
    // Details already deleted (PDPA): the link opens nothing any more.
    .is("erased_at", null)
    .maybeSingle();
  if (error) logPaymentError("entry payment", error);
  if (!data) return null;

  const row = data as unknown as Row;
  const fee = Number(row.events.member_price ?? 0);
  const today = bangkokToday();
  return {
    event: { clubId: row.events.club_id, fee, id: row.events.id, name: row.events.name },
    fullName: `${row.first_name} ${row.last_name}`.trim(),
    ref: row.ref,
    registrationId: row.registration_id,
    registrationStatus: row.event_registrations.status,
    returned: row.review_status === "returned",
    today,
    ...entryPay({
      eventDate: row.events.event_date,
      eventStatus: row.events.status,
      fee,
      payments: [...row.event_registrations.payment_records].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      registrationStatus: row.event_registrations.status,
      slipWithEntry: row.events.slip_with_entry,
      today,
    }),
  };
}
