// Shape of payment_records.verification (jsonb) written by storePaymentSlip and by the people who
// decide about a payment, and how the admin review panel summarises it.
//
// No names of payers in here: when an event's entrants are erased (PDPA) the payment stays for the
// books, and only its `payer_name` is emptied.

import { type DuplicateWarning, duplicateWarningText } from "./duplicates";

export type AutoCheckState = "passed" | "failed" | "unavailable" | "skipped";

/** What was found when the server looked for the QR on the slip. */
export type SlipQrState = "read" | "payment" | "damaged" | "other" | "not-found" | "pdf" | "error";

export type SlipQrCheck = {
  /** Sending bank (3 digits); null for a wallet. */
  bank_code?: string | null;
  bank_name?: string | null;
  checked_at: string;
  /** The text of the QR, drawn again so staff can scan it with their own bank app. */
  payload?: string;
  reference?: string;
  state: SlipQrState;
};

export type PaymentVerification = {
  auto?: {
    amount?: number | null;
    checked_at: string;
    code?: number | null;
    message?: string | null;
    provider: "slipok";
    reasons: string[];
    receiver?: { account: string | null; bank: string | null; name: string | null };
    sender?: { bank: string | null; name: string | null };
    state: AutoCheckState;
    trans_ref?: string | null;
    transferred_at?: string | null;
  };
  duplicates?: DuplicateWarning[];
  expected_amount?: number;
  file?: { height?: number | null; mime: string; sha256: string; size: number; width?: number | null };
  /** Earlier slip files of this payment (the payer sent a new one after a rejection), with the reason they were given. */
  history?: Array<{ file_id: string; reason?: string; replaced_at: string }>;
  /** The QR on the slip. Missing on slips from before it was read. */
  qr?: SlipQrCheck;
  /** Money given back: the day it was sent, and when that was recorded. */
  refund?: { recorded_at: string; refunded_on: string };
  /** Why the slip was not accepted, in words for the payer. The staff note stays internal. */
  rejection?: { at: string; reason: string };
  verified_by?: "slipok";
  version?: 1;
};

export function readVerification(value: unknown): PaymentVerification {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as PaymentVerification) : {};
}

export type VerificationSummary = {
  duplicates: string[];
  /** "ผ่านอัตโนมัติ" / "ต้องตรวจเอง", or null when no automatic check ran. */
  label: string | null;
  reasons: string[];
  tone: "success" | "warning" | "neutral";
};

const unavailableText = "ตรวจอัตโนมัติไม่ได้ตอนนี้ (บริการตรวจสลิปไม่ตอบ) ตรวจเองจากรูปสลิป";

export function summarizeVerification(value: unknown): VerificationSummary {
  const verification = readVerification(value);
  const duplicates = (verification.duplicates ?? []).map(duplicateWarningText);
  const auto = verification.auto;

  if (!auto || auto.state === "skipped") {
    return { duplicates, label: duplicates.length ? "ต้องตรวจเอง" : null, reasons: auto?.reasons ?? [], tone: duplicates.length ? "warning" : "neutral" };
  }
  if (auto.state === "passed" && !duplicates.length) {
    return { duplicates, label: "ผ่านอัตโนมัติ", reasons: [], tone: "success" };
  }
  const reasons = auto.state === "unavailable" ? [unavailableText] : auto.reasons;
  return { duplicates, label: "ต้องตรวจเอง", reasons, tone: "warning" };
}
