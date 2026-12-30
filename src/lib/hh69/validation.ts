import { z } from "zod";

import { hh69FieldLabels } from "./errors";
import type { Hh69Applicant } from "./types";

// The sign-up form checks itself in the browser with these rules: no eval, which the script policy refuses.
z.config({ jitless: true });

/**
 * Applicant rules shared by the wizard (step 1) and the server action, so the message the
 * applicant sees and the check the server runs never disagree. hh69.book_rounds re-checks the
 * same rules in the database; this file only makes the answer friendlier and earlier.
 */

/** Field order on the form (and in "ยังกรอกไม่ครบ … ช่อง: …" messages). */
export const HH69_FIELDS = ["first_name", "last_name", "nickname", "emp_id", "member_no", "phone", "line_id"] as const;
export type Hh69Field = (typeof HH69_FIELDS)[number];

/** What the applicant typed, before normalising. */
export type Hh69ApplicantDraft = Record<Hh69Field, string>;

export type Hh69ApplicantFlags = { require_line_id: boolean; require_member_no: boolean; require_nickname: boolean };

/** Format checks only: the database decides which optional fields the cohort requires. */
export const HH69_FORMAT_ONLY: Hh69ApplicantFlags = { require_line_id: false, require_member_no: false, require_nickname: false };

export const HH69_EMPTY_DRAFT: Hh69ApplicantDraft = {
  emp_id: "",
  first_name: "",
  last_name: "",
  line_id: "",
  member_no: "",
  nickname: "",
  phone: "",
};

export const HH69_EMP_ID_PATTERN = /^[0-9A-Z-]{4,12}$/;
export const HH69_PHONE_PATTERN = /^0\d{8,9}$/;

const THAI_DIGITS = /[๐-๙]/g;

/** "๐๘๑" → "081" (Thai keyboards type Thai digits by default). */
export function hh69ThaiDigits(value: string) {
  return value.replace(THAI_DIGITS, (digit) => String(digit.charCodeAt(0) - 0x0e50));
}

/** " uat ๐๐1 " → "UAT001": spaces removed, upper case, Thai digits converted (same as the database). */
export function hh69NormalizeEmpId(value: string) {
  return hh69ThaiDigits(value).replace(/\s+/g, "").toUpperCase();
}

/**
 * "081-234-5678", "(081) 234 5678", "+66 81 234 5678", "๐๘๑…" → "0812345678". Returns null when the
 * text holds anything other than digits and the usual separators, so "08a1234567" is rejected
 * rather than silently becoming another number.
 */
export function hh69NormalizePhone(value: string): string | null {
  const raw = hh69ThaiDigits(value).trim();
  if (!raw) return "";
  if (/[^0-9+\s\-().]/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+66") || (digits.length === 11 && digits.startsWith("66"))) return `0${digits.slice(2)}`;
  return digits;
}

const asText = z.unknown().transform((value) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : ""));

function textField(
  field: Hh69Field,
  options: { max: number; normalize?: (value: string) => string; pattern?: RegExp; patternMessage?: string; required: boolean },
) {
  const label = hh69FieldLabels[field];
  const normalize = options.normalize ?? ((value: string) => hh69ThaiDigits(value).trim());
  let schema = z.string().overwrite(normalize);
  if (options.required) schema = schema.min(1, { error: `กรุณากรอก${label}` });
  schema = schema.max(options.max, { error: `${label}ยาวเกิน ${options.max} ตัวอักษร` });
  const { pattern, patternMessage } = options;
  if (pattern) schema = schema.refine((value) => value === "" || pattern.test(value), { error: patternMessage ?? `${label}ไม่ถูกต้อง` });
  return asText.pipe(schema);
}

/** One zod schema per cohort's required-field flags; the output is ready for hh69.book_rounds. */
export function hh69ApplicantSchema(flags: Hh69ApplicantFlags) {
  return z
    .object({
      emp_id: textField("emp_id", {
        max: 12,
        normalize: hh69NormalizeEmpId,
        pattern: HH69_EMP_ID_PATTERN,
        patternMessage: "รหัสพนักงานใช้ตัวเลข อักษรอังกฤษ หรือขีด (-) ได้ 4–12 ตัว",
        required: true,
      }),
      first_name: textField("first_name", { max: 80, required: true }),
      last_name: textField("last_name", { max: 80, required: true }),
      line_id: textField("line_id", { max: 50, required: flags.require_line_id }),
      member_no: textField("member_no", { max: 30, required: flags.require_member_no }),
      nickname: textField("nickname", { max: 40, required: flags.require_nickname }),
      phone: asText.pipe(
        z
          .string()
          .refine((value) => hh69NormalizePhone(value) !== "", { error: "กรุณากรอกเบอร์โทรศัพท์" })
          .refine((value) => {
            const phone = hh69NormalizePhone(value);
            return phone === "" || (phone !== null && HH69_PHONE_PATTERN.test(phone));
          }, { error: "เบอร์โทรศัพท์ต้องเป็นตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0 เช่น 0812345678" })
          .transform((value) => hh69NormalizePhone(value) ?? ""),
      ),
    })
    .transform(
      (value): Hh69Applicant => ({
        emp_id: value.emp_id,
        first_name: value.first_name,
        last_name: value.last_name,
        line_id: value.line_id || null,
        member_no: value.member_no || null,
        nickname: value.nickname || null,
        phone: value.phone,
      }),
    );
}

export type Hh69ApplicantCheck =
  | { ok: true; value: Hh69Applicant }
  | { errors: Partial<Record<Hh69Field, string>>; fields: Hh69Field[]; ok: false };

/** Validates a draft (or any untrusted object) and returns the first message per field, in form order. */
export function hh69ValidateApplicant(raw: unknown, flags: Hh69ApplicantFlags): Hh69ApplicantCheck {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const result = hh69ApplicantSchema(flags).safeParse(input);
  if (result.success) return { ok: true, value: result.data };

  const errors: Partial<Record<Hh69Field, string>> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && (HH69_FIELDS as readonly string[]).includes(field) && !errors[field as Hh69Field]) {
      errors[field as Hh69Field] = issue.message;
    }
  }
  const fields = HH69_FIELDS.filter((field) => errors[field]);
  return { errors, fields, ok: false };
}

/** "ยังกรอกไม่ครบหรือไม่ถูกต้อง 2 ช่อง: ชื่อ, เบอร์โทรศัพท์" */
export function hh69ApplicantProblemMessage(fields: readonly Hh69Field[]) {
  return `ยังกรอกไม่ครบหรือไม่ถูกต้อง ${fields.length} ช่อง: ${fields.map((field) => hh69FieldLabels[field]).join(", ")}`;
}

/** Payload of the confirm button. Every part is re-checked on the server (and again in the database). */
export const hh69BookingRequestSchema = z.object({
  applicant: z.record(z.string(), z.unknown()),
  cohortId: z.uuid(),
  roundIds: z.array(z.uuid()).min(1).max(5),
  termsVersion: z.number().int().min(1),
});

export type Hh69BookingRequest = z.input<typeof hh69BookingRequestSchema>;
