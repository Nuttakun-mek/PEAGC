// What an entrant tells the club about a transfer: the slip, whose account paid, and when.
// Pure and shared by the browser (marks the wrong field) and the server (checks it all again), for
// the entry form, the entrant's own page and any other form that takes a slip without an account.

import { bangkokToday } from "../membership/lifecycle";

/** The input names of the slip part of a form. */
export type EntrySlipField = "slip" | "payerName" | "transferredDate" | "transferredTime";

/** In the order they stand on the page: the first wrong one gets the focus. */
export const entrySlipFields: readonly EntrySlipField[] = ["slip", "payerName", "transferredDate", "transferredTime"];

/** DOM id of the block around a field; its first control is the one to focus. */
export function entrySlipFieldId(field: EntrySlipField) {
  return `entry-field-${field}`;
}

/** `payment_records.payer_name` takes at most this many characters. */
export const PAYER_NAME_MAX = 160;
/** A phone or bank clock may run a little ahead of ours. */
const CLOCK_SLACK_MS = 10 * 60 * 1000;
/** Older than this is a slip of something else, or a wrong date. */
const OLDEST_DAYS = 180;
const DAY_MS = 86_400_000;

/** Date and time as typed (Bangkok wall time) → ISO instant, or null when either is missing or impossible. */
export function entrySlipTransferredAt(date: string, time: string): string | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!day || !clock) return null;
  const parsed = new Date(`${date.trim()}T${time.trim()}:00+07:00`);
  // "2026-02-31" rolls over instead of failing, so compare the day that came out.
  if (Number.isNaN(parsed.getTime()) || bangkokToday(parsed) !== date.trim()) return null;
  return parsed.toISOString();
}

/** One line, single spaces. */
export function cleanPayerName(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

/** What is wrong with the slip fields, in words that say what to do; an empty object = all fine. */
export function entrySlipErrors(
  values: { hasFile: boolean; payerName: string; transferredDate: string; transferredTime: string },
  now: Date,
): Partial<Record<EntrySlipField, string>> {
  const errors: Partial<Record<EntrySlipField, string>> = {};
  if (!values.hasFile) errors.slip = "แนบสลิปโอนเงินก่อนส่ง";

  const name = cleanPayerName(values.payerName);
  if (!name) errors.payerName = "กรอกชื่อเจ้าของบัญชีที่ใช้โอน";
  else if (name.length > PAYER_NAME_MAX) errors.payerName = `ชื่อบัญชียาวเกิน ${PAYER_NAME_MAX} ตัวอักษร`;
  // Digits only = somebody typed the account number, which the club neither needs nor wants to keep.
  else if (!/\p{L}/u.test(name)) errors.payerName = "ใส่ชื่อเจ้าของบัญชี ไม่ใช่เลขที่บัญชี";

  const date = values.transferredDate.trim();
  const time = values.transferredTime.trim();
  const today = bangkokToday(now);
  if (!date) errors.transferredDate = "เลือกวันที่โอน";
  else if (!entrySlipTransferredAt(date, "12:00")) errors.transferredDate = "วันที่โอนไม่ถูกต้อง เลือกวันที่ใหม่";
  else if (date > today) errors.transferredDate = "วันที่โอนยังมาไม่ถึง ดูวันที่บนสลิปอีกครั้ง";
  else if (Date.parse(today) - Date.parse(date) > OLDEST_DAYS * DAY_MS) errors.transferredDate = "วันที่โอนเก่ากว่า 6 เดือน ดูวันที่บนสลิปอีกครั้ง";

  if (!time) errors.transferredTime = "เลือกเวลาที่โอน ดูได้จากสลิป";
  else {
    const at = entrySlipTransferredAt(today, time);
    if (!at) errors.transferredTime = "เวลาที่โอนไม่ถูกต้อง เลือกเวลาใหม่";
    else if (date === today && Date.parse(at) > now.getTime() + CLOCK_SLACK_MS) errors.transferredTime = "เวลาที่โอนยังมาไม่ถึง ดูเวลาบนสลิปอีกครั้ง";
  }
  return errors;
}

/** The first wrong field in page order, for the focus and for a one-line message. */
export function firstEntrySlipError(errors: Partial<Record<EntrySlipField, string>>): { field: EntrySlipField; message: string } | null {
  for (const field of entrySlipFields) {
    const message = errors[field];
    if (message) return { field, message };
  }
  return null;
}
