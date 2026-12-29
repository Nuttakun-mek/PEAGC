// What the entry form gets back from the server: sent, or what stands in the way in words the
// entrant can act on. Pure, shared by the actions and the forms.

import { type EntryField, entryFieldErrors, entryFieldLabels, fieldFromDbDetail } from "./input";
import { entryMessages } from "./labels";
import type { EntrySlipField } from "./pay-fields";

/** Messages per input; the names of the person fields and of the slip fields never overlap. */
export type EntryErrors = Partial<Record<EntryField | EntrySlipField, string>>;

export type EntryProblem = {
  errors?: EntryErrors;
  /** The next useful thing besides the form itself. */
  help?: "lookup" | "sign-in";
  message: string;
  ok: false;
};

export type EntrySendAnswer = { ok: true; path: string; ref: string } | EntryProblem;

/** A refusal by its entryMessages key. */
export function entryProblem(status: string, extra: Pick<EntryProblem, "errors" | "help"> = {}): EntryProblem {
  return { message: entryMessages[status] ?? entryMessages["entry-failed"], ok: false, ...extra };
}

const labels: Record<EntryField | EntrySlipField, string> = {
  ...entryFieldLabels,
  payerName: "ชื่อบัญชีที่โอน",
  slip: "สลิปโอนเงิน",
  transferredDate: "วันที่โอน",
  transferredTime: "เวลาที่โอน",
};

/** Wrong fields as one problem: the field's own message, or which fields to look at. Null when there are none. */
export function entryFieldsProblem(errors: EntryErrors): EntryProblem | null {
  const fields = Object.keys(errors) as (EntryField | EntrySlipField)[];
  if (!fields.length) return null;
  const message = fields.length === 1 ? (errors[fields[0]] ?? "") : `ตรวจข้อมูล ${fields.length} ช่อง: ${fields.map((field) => labels[field]).join(", ")}`;
  return { errors, message, ok: false };
}

/** The problem without one of its fields: a field is no longer red once somebody works on it. */
export function settleField(problem: EntryProblem | null, field: string) {
  return entryFieldsProblem(Object.fromEntries(Object.entries(problem?.errors ?? {}).filter(([key]) => key !== field)));
}

const onField = (field: EntryField, message: string): EntryProblem => ({ errors: { [field]: message }, message, ok: false });

/** Closed while they were filling it in: whoever has paid already must know what to do about the money. */
const notTaken = (status: string): EntryProblem => ({ message: `${entryMessages[status]} ใบสมัครนี้ยังไม่ได้ส่ง ถ้าโอนเงินไปแล้ว ติดต่อเจ้าหน้าที่ชมรม`, ok: false });

/** Every refusal of submit_event_entry and resubmit_event_entry; `details` names the field of INVALID. */
export function entryProblemFromDb(error: { code?: string | null; details?: string | null; message?: string | null }): EntryProblem {
  switch (error.message) {
    case "ALREADY_REGISTERED":
      return {
        errors: { employee_code: "รหัสพนักงานนี้สมัครแล้ว" },
        help: "lookup",
        message: "รหัสพนักงานนี้สมัครกิจกรรมนี้แล้ว ถ้าเพิ่งกดส่ง แปลว่าใบสมัครถึงชมรมแล้ว ไม่ต้องโอนซ้ำ ถ้าโอนเกินไปแล้ว ติดต่อเจ้าหน้าที่ชมรม",
        ok: false,
      };
    case "INVALID": {
      const field = fieldFromDbDetail(error.details);
      return field ? onField(field, entryFieldErrors[field]) : entryProblem("entry-invalid");
    }
    case "TOO_MANY":
      return onField("phone", entryMessages["entry-too-many"]);
    case "TERMS_CHANGED":
      return entryProblem("terms-changed", { errors: { terms: entryMessages["terms-changed"] } });
    case "MEMBER_NOT_APPROVED":
      return entryProblem("member-not-approved", { help: "sign-in" });
    case "NOT_OPEN_YET":
      return notTaken("entry-not-open");
    case "MODULE_DISABLED":
      return notTaken("module-disabled");
    case "EVENT_CLOSED":
    case "EVENT_NOT_FOUND":
      return notTaken("entry-closed");
    default:
      // A fault, not a refusal. `details` stays out of the log: it may hold what was typed.
      console.error("[entry] database:", error.code ?? "-", error.message ?? "");
      return entryProblem("entry-failed");
  }
}
