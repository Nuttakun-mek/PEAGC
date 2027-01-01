import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchAllRows } from "@/lib/supabase/fetch-all";

import { type DecidableEntry, type DecidablePayment, decisionColumns, decisionEntryColumns } from "./decision";
import { type MatchLine, matchStatement } from "./statement-match";

/** An accepted payment older than this has no line waiting: unmatched lines are deleted after 90 days. */
const ACCEPTED_DAYS = 120;

export type StatementImport = { created_at: string; date_from: string | null; date_to: string | null; file_name: string | null; id: string; line_count: number; new_count: number };

type LineRow = { amount: number | string; booked_at: string; counterparty: string | null; description: string | null; has_time: boolean; id: string; reference: string | null };

/** A payment with a slip and no statement line yet. */
export type StatementPayment = DecidablePayment & {
  bank_statement_lines: unknown;
  created_at: string;
  event_registrations: (DecidableEntry & { guest_name: string | null }) | null;
  members: { full_name: string } | null;
  payer_name: string | null;
  slip_transaction_ref: string | null;
};

export const toMatchLine = (row: LineRow): MatchLine => ({
  amount: Number(row.amount),
  bookedAt: row.booked_at,
  counterparty: row.counterparty,
  description: row.description,
  hasTime: row.has_time,
  id: row.id,
  reference: row.reference,
});

/** Pairs that were confirmed, the last ones first. */
export type ConfirmedPair = LineRow & {
  matched_at: string;
  payment_records: Pick<StatementPayment, "description" | "event_registrations" | "id" | "members" | "payer_name" | "purpose" | "status" | "transferred_at"> | null;
};

export async function loadConfirmedPairs(supabase: SupabaseClient, clubId: string) {
  const { data, error } = await supabase
    .from("bank_statement_lines")
    .select(
      `id, booked_at, has_time, amount, description, counterparty, reference, matched_at,
       payment_records(id, status, purpose, description, payer_name, transferred_at, members(full_name), event_registrations(${decisionEntryColumns}, guest_name))`,
    )
    .eq("club_id", clubId)
    .not("matched_payment_id", "is", null)
    .order("matched_at", { ascending: false })
    .limit(50)
    .returns<ConfirmedPair[]>();
  return { error, pairs: data ?? [] };
}

/**
 * The bank statement against the slips: lines that belong to nobody yet, every payment that could
 * own one, and what fits. `supabase` is the staff member's own client; without a finance role
 * everything comes back empty (RLS).
 */
export async function loadStatement(supabase: SupabaseClient, clubId: string) {
  const since = new Date(Date.now() - ACCEPTED_DAYS * 86_400_000).toISOString();
  const [lines, payments, imports] = await Promise.all([
    fetchAllRows<LineRow>((from, to) =>
      supabase
        .from("bank_statement_lines")
        .select("id, booked_at, has_time, amount, description, counterparty, reference")
        .eq("club_id", clubId)
        .is("matched_payment_id", null)
        .order("booked_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<StatementPayment>((from, to) =>
      supabase
        .from("payment_records")
        .select(
          `${decisionColumns}, created_at, payer_name, slip_transaction_ref, members(full_name), bank_statement_lines(id),
           event_registrations(${decisionEntryColumns}, guest_name)`,
        )
        .eq("club_id", clubId)
        .not("slip_file_id", "is", null)
        .or(`status.eq.review,and(status.in.(approved,refunded),created_at.gte.${since})`)
        .order("created_at")
        .order("id")
        .range(from, to)
        .returns<StatementPayment[]>(),
    ),
    supabase.from("bank_statement_imports").select("id, file_name, date_from, date_to, line_count, new_count, created_at").eq("club_id", clubId).order("created_at", { ascending: false }).limit(50),
  ]);

  const files = (imports.data ?? []) as StatementImport[];
  // One line per payment, but an embedded "many" side comes back as a list.
  const open = (payments.data ?? []).filter((payment) => ![payment.bank_statement_lines].flat().some(Boolean));
  const { byPayment, leftover } = matchStatement({
    lines: (lines.data ?? []).map(toMatchLine),
    payments: open.map((payment) => ({
      amount: Number(payment.amount),
      id: payment.id,
      payerName: payment.payer_name ?? payment.members?.full_name ?? null,
      reference: payment.slip_transaction_ref,
      transferredAt: payment.transferred_at,
    })),
    periods: files.flatMap((file) => (file.date_from && file.date_to ? [{ from: file.date_from, importedAt: file.created_at, to: file.date_to }] : [])),
  });
  return { error: lines.error ?? payments.error ?? imports.error, files, leftover, matches: byPayment, payments: open };
}
