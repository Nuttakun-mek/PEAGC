import { ExternalLink } from "lucide-react";

import { fieldHint } from "@/components/ui/styles";
import { hh69FieldLabels } from "@/lib/hh69/errors";
import type { Hh69PublicCohort } from "@/lib/hh69/public";
import type { Hh69ApplicantDraft, Hh69Field } from "@/lib/hh69/validation";

export const hh69FieldDomId = (field: Hh69Field) => `hh69-field-${field}`;

/** Same look as fieldInputClass("lg"), with the border colour chosen here so red always wins. */
export function hh69InputClass(invalid: boolean) {
  return `mt-1.5 h-12 w-full rounded-lg border bg-white px-3 text-ink outline-none transition focus:ring-4 ${
    invalid ? "border-danger focus:border-danger focus:ring-danger/15" : "border-line focus:border-brand-600 focus:ring-brand-600/10"
  }`;
}

type FieldSpec = {
  autoCapitalize?: "characters" | "none" | "words";
  autoComplete: string;
  field: Hh69Field;
  hint?: string;
  inputMode?: "numeric" | "tel" | "text";
  required: boolean;
  type?: "tel" | "text";
  wide?: boolean;
};

function fieldSpecs(cohort: Hh69PublicCohort): FieldSpec[] {
  return [
    { autoComplete: "given-name", field: "first_name", required: true },
    { autoComplete: "family-name", field: "last_name", required: true },
    { autoComplete: "nickname", field: "nickname", required: cohort.require_nickname },
    { autoCapitalize: "characters", autoComplete: "off", field: "emp_id", hint: "ตัวเลขหรืออักษรอังกฤษ 4–12 ตัว", required: true },
    {
      autoComplete: "off",
      field: "member_no",
      hint: cohort.require_roster ? "ต้องตรงกับทะเบียนสมาชิกสมาคมของรหัสพนักงานนี้" : undefined,
      required: cohort.require_member_no,
      wide: true,
    },
    { autoComplete: "tel-national", field: "phone", hint: "เช่น 0812345678", inputMode: "tel", required: true, type: "tel" },
    { autoCapitalize: "none", autoComplete: "off", field: "line_id", required: cohort.require_line_id },
  ];
}

/** Step 1 ข้อมูลผู้สมัคร. Required marks follow the cohort's flags; Thai digits are accepted everywhere. */
export function Hh69ApplicantFields({
  cohort,
  draft,
  errors,
  onChange,
  shakeClass,
}: {
  cohort: Hh69PublicCohort;
  draft: Hh69ApplicantDraft;
  errors: Partial<Record<Hh69Field, string>>;
  onChange: (field: Hh69Field, value: string) => void;
  shakeClass: (domId: string) => string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fieldSpecs(cohort).map((spec) => {
        const id = hh69FieldDomId(spec.field);
        const error = errors[spec.field];
        const describedBy = [error ? `${id}-error` : null, spec.hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;
        const lookup = spec.field === "member_no" && cohort.member_lookup_url ? cohort.member_lookup_url : null;
        return (
          <div className={`${spec.wide ? "sm:col-span-2" : ""} ${shakeClass(id)}`} key={spec.field}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <label className="block text-sm font-medium text-ink-muted" htmlFor={id}>
                {hh69FieldLabels[spec.field]}
                {spec.required ? (
                  <span aria-hidden="true" className="text-danger">
                    {" "}
                    *
                  </span>
                ) : (
                  <span className="font-normal text-ink-subtle"> (ไม่บังคับ)</span>
                )}
              </label>
              {lookup ? (
                <a
                  className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-600 underline-offset-2 hover:underline"
                  href={lookup}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {cohort.member_lookup_label || "ค้นหาหมายเลขสมาชิก"}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">(เปิดหน้าใหม่)</span>
                </a>
              ) : null}
            </div>
            <input
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              aria-required={spec.required || undefined}
              autoCapitalize={spec.autoCapitalize}
              autoComplete={spec.autoComplete}
              autoCorrect="off"
              className={hh69InputClass(Boolean(error))}
              id={id}
              inputMode={spec.inputMode}
              maxLength={spec.field === "phone" ? 20 : 80}
              name={spec.field}
              onChange={(event) => onChange(spec.field, event.target.value)}
              spellCheck={false}
              type={spec.type ?? "text"}
              value={draft[spec.field]}
            />
            {error ? (
              <p className="mt-1 text-sm font-medium text-danger" id={`${id}-error`}>
                {error}
              </p>
            ) : null}
            {spec.hint ? (
              <span className={fieldHint} id={`${id}-hint`}>
                {spec.hint}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
