import type { ConfirmedPair, StatementPayment, loadStatement } from "@/lib/payments/statement-load";
import { type MatchLine, matchStatement } from "@/lib/payments/statement-match";

// Invented rows for the preview without a login (?bypass=admin).

const payment = (id: string, name: string, transferredAt: string, more: Partial<StatementPayment> = {}): StatementPayment => ({
  amount: 1500,
  bank_statement_lines: null,
  created_at: transferredAt,
  description: null,
  event_registrations: { event_entries: { ref: "K7M2QP" }, events: { name: "คัดตัวนักกีฬา" }, guest_name: name, id: `sample-registration-${id}`, member_id: null, status: "pending_review" },
  id: `sample-payment-${id}`,
  member_id: null,
  members: null,
  note: null,
  payer_name: name,
  purpose: "event",
  receipt_no: null,
  slip_file_id: `sample-file-${id}`,
  slip_transaction_ref: null,
  status: "review",
  transferred_at: transferredAt,
  verification: null,
  ...more,
});

const line = (id: string, bookedAt: string, counterparty: string | null): MatchLine => ({ amount: 1500, bookedAt, counterparty, description: "รับโอนเงิน", hasTime: true, id: `sample-line-${id}`, reference: null });

const payments = [
  payment("1", "กานดา ตีตรง", "2026-12-28T03:15:00.000Z"),
  payment("2", "สมชาย ใจดี", "2026-12-28T05:00:00.000Z"),
  payment("3", "วิภา รักกอล์ฟ", "2026-12-28T09:30:00.000Z"),
  payment("4", "ธนา พัตต์นิ่ง", "2026-12-29T02:00:00.000Z", { status: "approved" }),
];

const lines = [
  line("1", "2026-12-28T03:16:00.000Z", "น.ส. กานดา ตีต"),
  line("2", "2026-12-28T05:01:00.000Z", null),
  line("3", "2026-12-28T05:02:00.000Z", null),
  line("4", "2026-12-25T01:10:00.000Z", "นาย ตัวอย่าง ไม่มีสลิป"),
];

const files = [{ created_at: "2026-12-29T09:00:00.000Z", date_from: "2026-12-25", date_to: "2026-12-29", file_name: "statement.csv", id: "sample-import-1", line_count: 5, new_count: 5 }];
const { byPayment, leftover } = matchStatement({ lines, payments: payments.map((row) => ({ amount: Number(row.amount), id: row.id, payerName: row.payer_name, reference: null, transferredAt: row.transferred_at })), periods: [{ from: "2026-12-25", importedAt: files[0].created_at, to: "2026-12-29" }] });

export const sampleStatement: Awaited<ReturnType<typeof loadStatement>> = { error: null, files, leftover, matches: byPayment, payments };

export const sampleConfirmed: ConfirmedPair[] = [
  {
    amount: 1500,
    booked_at: "2026-12-27T04:21:00.000Z",
    counterparty: "นาย ประเสริฐ ตีไ",
    description: "รับโอนเงิน",
    has_time: true,
    id: "sample-line-5",
    matched_at: "2026-12-28T01:00:00.000Z",
    payment_records: payment("5", "ประเสริฐ ตีไกล", "2026-12-27T04:20:00.000Z", { status: "approved" }),
    reference: null,
  },
];
