// The step-by-step entry form of /apply/<link name>: which steps an event has, and what the browser
// keeps so that somebody who pays in their bank app comes back to where they were. Pure functions.

import { type EntryField, type EntryValues, emptyEntryValues } from "./input";
import { type EntrySlipField, entrySlipFields } from "./pay-fields";

export type EntryFormStep = "person" | "terms" | "pay" | "confirm";

export const entryFormStepInfo: Record<EntryFormStep, { short: string; title: string }> = {
  confirm: { short: "ตรวจและส่ง", title: "ตรวจและส่งใบสมัคร" },
  pay: { short: "ชำระเงิน", title: "ชำระค่าสมัคร" },
  person: { short: "ผู้สมัคร", title: "ข้อมูลผู้สมัคร" },
  terms: { short: "ประกาศ", title: "ประกาศจากชมรม" },
};

/** ผู้สมัคร → ประกาศ → ชำระเงิน → ตรวจและส่ง, without the steps this event does not have. */
export function entryFormSteps({ hasPay, hasTerms }: { hasPay: boolean; hasTerms: boolean }): EntryFormStep[] {
  return ["person", ...(hasTerms ? (["terms"] as const) : []), ...(hasPay ? (["pay"] as const) : []), "confirm"];
}

/** The step where a field is filled in. */
export function entryStepOfField(field: EntryField | EntrySlipField): EntryFormStep {
  if (field === "terms") return "terms";
  return (entrySlipFields as readonly string[]).includes(field) ? "pay" : "person";
}

/** Browser storage: what was typed for one event. A signed-in member has their own, so the next person on a shared computer does not get it. */
export function entryDraftKey(eventId: string, memberUserId: string | null) {
  return `entry:draft:v1:${eventId}${memberUserId ? `:${memberUserId}` : ""}`;
}

/** Browser storage: the entry this browser sent last, as {event, ref}. Not its link: the phone number stays the second half of the key. */
export const ENTRY_LAST_KEY = "entry:last:v1";

export type EntryPayDraft = { payerName: string; transferredDate: string; transferredTime: string };

/** What the browser keeps until the entry is sent. A chosen file cannot be kept. */
export type EntryDraft = {
  pay: EntryPayDraft;
  /** The furthest step they opened, to come back to. "pay" also says that they may have sent the money already. */
  step: EntryFormStep;
  /** Version of the announcement they ticked "รับทราบ" for. */
  termsVersion: number | null;
  /** Only the fields they typed in; the rest comes from the page. */
  values: Partial<EntryValues>;
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

/** The stored draft, whatever an older version or a full disk left there. */
export function readEntryDraft(stored: string | null): EntryDraft {
  let source: Record<string, unknown> = {};
  try {
    source = record(JSON.parse(stored ?? "null"));
  } catch {
    // Not readable: start empty.
  }
  const pay = record(source.pay);
  const values = record(source.values);
  return {
    pay: { payerName: text(pay.payerName, 200), transferredDate: text(pay.transferredDate, 10), transferredTime: text(pay.transferredTime, 5) },
    step: (Object.keys(entryFormStepInfo) as EntryFormStep[]).find((key) => key === source.step) ?? "person",
    termsVersion: typeof source.termsVersion === "number" ? source.termsVersion : null,
    values: Object.fromEntries(
      Object.keys(emptyEntryValues)
        .filter((key) => typeof values[key] === "string")
        .map((key) => [key, text(values[key], 200)]),
    ),
  };
}

/** `draft.step` after opening `target`. With a payment step it stops there: the slip has to be chosen again after a reload. */
export function furthestEntryStep(steps: readonly EntryFormStep[], before: EntryFormStep, target: EntryFormStep): EntryFormStep {
  if (steps.indexOf(target) <= steps.indexOf(before)) return before;
  return target === "confirm" && steps.includes("pay") ? "pay" : target;
}

/**
 * The step to open when the page is loaded again (phones drop a page while the bank app is open):
 * the furthest one, as long as everything before it is still in order.
 */
export function resumeEntryStep(steps: readonly EntryFormStep[], furthest: EntryFormStep, done: { person: boolean; terms: boolean }): EntryFormStep {
  // A draft from when the event was full has no payment step in it.
  const wanted = furthest === "confirm" && steps.includes("pay") ? "pay" : furthest;
  if (wanted === "person" || !done.person || !steps.includes(wanted)) return "person";
  return steps.includes("terms") && !done.terms ? "terms" : wanted;
}
