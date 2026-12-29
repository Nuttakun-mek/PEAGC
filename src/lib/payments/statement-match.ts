// Pairs money on the bank statement with slips. Pure, and strict on purpose: everybody pays the
// same fee, so an equal amount says almost nothing. A pair is "sure" only when exactly one line
// and one payment fit each other; whenever two fit, a person decides. It never works out a pair by
// elimination: a slip that looks right may be the wrong one.

import { bangkokToday } from "../membership/lifecycle";

export type MatchLine = {
  amount: number;
  bookedAt: string;
  counterparty: string | null;
  description: string | null;
  /** False: the statement gives only the day. */
  hasTime: boolean;
  id: string;
  reference: string | null;
};

export type MatchPayment = {
  amount: number;
  id: string;
  /** Whose account paid, as typed next to the slip (else the member's own name). */
  payerName: string | null;
  /** Transaction reference read from the slip. */
  reference: string | null;
  transferredAt: string | null;
};

/** One imported file: the days it covers and when it was imported. */
export type MatchPeriod = { from: string; importedAt: string; to: string };

export type MatchReason = "name" | "reference" | "time";

export type PaymentMatch =
  /** One line, and the line fits no other payment. */
  | { line: MatchLine; reasons: MatchReason[]; state: "sure" }
  /** A person has to pick: several fit (`tied`), or only the amount and the day are right. */
  | { lines: MatchLine[]; state: "choose"; tied: boolean }
  /** The file covers that time and the money is not in it. */
  | { state: "missing" }
  /** No imported file covers that time yet. */
  | { state: "not-covered" };

/** The payer types the time from the slip, and banks book a transfer a moment later. */
const TIME_WINDOW_MS = 3 * 60_000;
/** How far away a line of the same amount is still worth showing. */
const NEAR_MS = 36 * 3_600_000;
const NEAR_LINES = 5;
/** Shorter "references" are branch or channel codes that many lines share. */
const REFERENCE_MIN = 10;

const compact = (text: string | null) => (text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function sameReference(line: MatchLine, payment: MatchPayment) {
  const reference = compact(payment.reference);
  return reference.length >= REFERENCE_MIN && (compact(line.reference).includes(reference) || compact(line.description).includes(reference));
}

/** The statement carries the same kind of reference as the slip, and it is another one. */
function otherReference(line: MatchLine, payment: MatchPayment) {
  const [onLine, onSlip] = [compact(line.reference), compact(payment.reference)];
  return onSlip.length >= 15 && onLine.length === onSlip.length && onLine !== onSlip;
}

// ---------- names ----------

/** A title becomes "§": what follows it is a person's name. Thai titles are often written without a space. */
const titles = /นางสาว|นาง|นาย|เด็กชาย|เด็กหญิง|(?<![\p{L}\p{M}])(?:น\.?\s?ส|ด\.?\s?ช|ด\.?\s?ญ|ดร|mrs|mr|miss|ms|dr)(?=[.\s])/giu;

const words = (text: string | null) => (text ?? "").normalize("NFKC").toLowerCase().replace(titles, " § ").match(/§|\p{L}[\p{L}\p{M}]*/gu) ?? [];
const sameScript = (a: string, b: string) => /[\u0e00-\u0e7f]/.test(a) === /[\u0e00-\u0e7f]/.test(b);
/** Banks cut names short, so the start is enough; one letter is not. */
const samePart = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

/**
 * The payer against the words of a statement line. Banks shorten names ("ทดสอบ หน++") and write
 * them in Thai or English, so: "match" needs the whole first name and the start of the surname,
 * "conflict" needs another person's name in the same alphabet, and everything else is "unknown".
 */
export function comparePayer(payerName: string | null, line: Pick<MatchLine, "counterparty" | "description">): "conflict" | "match" | "unknown" {
  const [first, surname] = words(payerName).filter((word) => word !== "§");
  if (!first || first.length < 2) return "unknown";
  const party = words(line.counterparty);
  const text = [...party, ...words(line.description)];

  const at = text.indexOf(first);
  if (at >= 0) {
    const next = text[at + 1];
    if (!surname || !next || next.length < 2 || !sameScript(next, surname)) return "unknown";
    return samePart(next, surname) ? "match" : "conflict";
  }
  const title = text.indexOf("§");
  const other = title >= 0 ? text[title + 1] : party[0];
  return other && other.length >= 2 && sameScript(other, first) && !samePart(other, first) ? "conflict" : "unknown";
}

// ---------- pairs ----------

/** Why this line can be this payment, or null. The amounts are already equal. */
function fit(line: MatchLine, payment: MatchPayment): MatchReason[] | null {
  if (!payment.transferredAt || otherReference(line, payment)) return null;
  if (!line.hasTime) {
    const sameDay = bangkokToday(new Date(line.bookedAt)) === bangkokToday(new Date(payment.transferredAt));
    return sameDay && comparePayer(payment.payerName, line) === "match" ? ["name"] : null;
  }
  if (Math.abs(Date.parse(line.bookedAt) - Date.parse(payment.transferredAt)) > TIME_WINDOW_MS) return null;
  const name = comparePayer(payment.payerName, line);
  return name === "conflict" ? null : name === "match" ? ["time", "name"] : ["time"];
}

const satang = (amount: number) => Math.round(amount * 100);

/**
 * `payments` are all payments that could own a line: the ones waiting for a decision and also the
 * accepted ones without a line, because their money is on the statement too and must not be given
 * to somebody else.
 */
export function matchStatement({ lines, payments, periods }: { lines: readonly MatchLine[]; payments: readonly MatchPayment[]; periods: readonly MatchPeriod[] }) {
  const byAmount = new Map<number, MatchLine[]>();
  for (const line of lines) byAmount.set(satang(line.amount), [...(byAmount.get(satang(line.amount)) ?? []), line]);
  const equal = (payment: MatchPayment) => byAmount.get(satang(payment.amount)) ?? [];

  const result = new Map<string, PaymentMatch>();
  const taken = new Set<string>();

  /** Pairs that fit only each other become "sure". Returns what fits every payment that is still open. */
  const settle = (test: (line: MatchLine, payment: MatchPayment) => MatchReason[] | null) => {
    const fits = new Map<string, Array<{ line: MatchLine; reasons: MatchReason[] }>>();
    const wanted = new Map<string, number>();
    for (const payment of payments) {
      if (result.has(payment.id)) continue;
      const found = equal(payment).flatMap((line) => {
        const reasons = taken.has(line.id) ? null : test(line, payment);
        return reasons ? [{ line, reasons }] : [];
      });
      fits.set(payment.id, found);
      for (const { line } of found) wanted.set(line.id, (wanted.get(line.id) ?? 0) + 1);
    }
    for (const [paymentId, found] of fits) {
      if (found.length !== 1 || wanted.get(found[0].line.id) !== 1) continue;
      result.set(paymentId, { ...found[0], state: "sure" });
      taken.add(found[0].line.id);
    }
    return fits;
  };

  // The bank's own reference settles a pair before anything weaker is looked at.
  const byReference = settle((line, payment) => (sameReference(line, payment) ? ["reference"] : null));
  const byTime = settle(fit);

  for (const payment of payments) {
    if (result.has(payment.id)) continue;
    const open = (line: MatchLine) => !taken.has(line.id);
    const tied = [...(byReference.get(payment.id) ?? []), ...(byTime.get(payment.id) ?? [])].map((found) => found.line).filter(open);
    if (tied.length) {
      result.set(payment.id, { lines: [...new Set(tied)], state: "choose", tied: true });
      continue;
    }
    const sent = payment.transferredAt ? Date.parse(payment.transferredAt) : null;
    const away = (line: MatchLine) => Math.abs(Date.parse(line.bookedAt) - (sent ?? 0));
    const near = sent === null ? [] : equal(payment).filter((line) => open(line) && away(line) <= NEAR_MS).sort((a, b) => away(a) - away(b));
    if (near.length) {
      result.set(payment.id, { lines: near.slice(0, NEAR_LINES), state: "choose", tied: false });
      continue;
    }
    const day = sent === null ? null : bangkokToday(new Date(sent));
    // A file downloaded at noon says nothing about the afternoon.
    const covered = periods.some((period) => day === null || (period.from <= day && day <= period.to && Date.parse(period.importedAt) > (sent ?? 0)));
    result.set(payment.id, { state: covered ? "missing" : "not-covered" });
  }

  return { byPayment: result, leftover: lines.filter((line) => !taken.has(line.id)) };
}
