import { ExternalLink } from "lucide-react";

import { hh69InputClass } from "@/components/hh69/public-fields";
import { fieldHint, fieldLabel } from "@/components/ui/styles";
import type { EntryErrors } from "@/lib/entries/answer";
import { type EntryValues, entryFieldId, entryFieldLabels } from "@/lib/entries/input";
import type { EntryEvent } from "@/lib/entries/load";

/** What the fields need to know about the event. */
export type EntryFieldsEvent = Pick<EntryEvent, "associationLookup" | "divisions" | "requireAssociation">;

/** A member's code and name come from the club's record: shown, not typed. */
export const memberIdentity = ["employee_code", "first_name", "last_name"] as const satisfies readonly (keyof EntryValues)[];

type TextSpec = {
  field: keyof EntryValues;
  hint?: string;
  input: React.InputHTMLAttributes<HTMLInputElement>;
  required?: boolean;
  wide?: boolean;
};

function personSpecs(event: EntryFieldsEvent): TextSpec[] {
  return [
    { field: "employee_code", hint: "ตามบัตรพนักงาน", input: { autoCapitalize: "characters", autoComplete: "off" }, required: true },
    { field: "title_prefix", input: { autoComplete: "honorific-prefix", list: "entry-title-prefixes" } },
    { field: "first_name", hint: "ไม่ต้องใส่คำนำหน้า", input: { autoComplete: "given-name" }, required: true },
    { field: "last_name", input: { autoComplete: "family-name" }, required: true },
    { field: "phone", hint: "ใช้คู่กับเลขที่ใบสมัคร เมื่อกลับมาดูสถานะ", input: { autoComplete: "tel-national", inputMode: "tel", type: "tel" }, required: true },
    { field: "department", input: { autoComplete: "off" } },
    {
      field: "association_code",
      hint: event.associationLookup ? "ไม่ทราบเลข กดลิงก์ด้านบน หาเลขของคุณ แล้วกลับมากรอกที่นี่" : "ไม่ทราบเลข สอบถามเจ้าหน้าที่ชมรม",
      input: { autoComplete: "off" },
      required: event.requireAssociation,
      wide: true,
    },
  ];
}

/**
 * The person and the competition part of an entry, for the sign-up form and for correcting an
 * entry staff sent back. Every field sits in a block with id entryFieldId(field).
 */
export function EntryPersonFields({
  errors,
  event,
  locked,
  lockedNote,
  onChange,
  shakeClass = () => "",
  values,
}: {
  errors: EntryErrors;
  event: EntryFieldsEvent;
  /** Fields that follow the member's record. */
  locked: readonly (keyof EntryValues)[];
  /** Under the locked name: where a mistake in it is corrected. */
  lockedNote?: React.ReactNode;
  onChange: (field: keyof EntryValues, value: string) => void;
  shakeClass?: (id: string) => string;
  values: EntryValues;
}) {
  const block = (field: keyof EntryValues, wide = false) => ({ className: `min-w-0 ${wide ? "sm:col-span-2" : ""} ${shakeClass(entryFieldId(field))}`, id: entryFieldId(field) });

  const textField = ({ field, hint, input, required, wide }: TextSpec) => {
    const id = `${entryFieldId(field)}-input`;
    const error = errors[field];
    return (
      <div key={field} {...block(field, wide)}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <label className={fieldLabel} htmlFor={id}>
            {entryFieldLabels[field]}
            {required ? (
              <span aria-hidden="true" className="text-danger">
                {" "}*
              </span>
            ) : (
              <span className="font-normal text-ink-subtle"> (ไม่บังคับ)</span>
            )}
          </label>
          {field === "association_code" && event.associationLookup ? (
            <a
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-600 underline-offset-2 hover:underline"
              href={event.associationLookup.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {event.associationLookup.label || "ค้นหาหมายเลขสมาชิก"}
              <ExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only">(เปิดหน้าใหม่)</span>
            </a>
          ) : null}
        </div>
        <input
          {...input}
          aria-describedby={[error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          autoCorrect="off"
          className={hh69InputClass(Boolean(error))}
          id={id}
          maxLength={field === "department" ? 160 : 80}
          name={field}
          onChange={(change) => onChange(field, change.target.value)}
          spellCheck={false}
          value={values[field]}
        />
        {error ? (
          <p className="mt-1 text-sm font-medium text-danger" id={`${id}-error`}>
            {error}
          </p>
        ) : null}
        {hint ? (
          <span className={fieldHint} id={`${id}-hint`}>
            {hint}
          </span>
        ) : null}
      </div>
    );
  };

  const divisionError = errors.division;
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {locked.length ? (
          <div className="rounded-lg border border-line bg-canvas px-4 py-3 sm:col-span-2">
            <p className="text-base font-semibold text-ink">{[values.title_prefix, values.first_name, values.last_name].filter(Boolean).join(" ")}</p>
            {values.employee_code ? <p className="text-sm tabular-nums text-ink-muted">รหัสพนักงาน {values.employee_code}</p> : null}
            {lockedNote ? <div className="mt-1 text-sm text-ink-muted">{lockedNote}</div> : null}
            {locked.map((field) => (
              <input key={field} name={field} type="hidden" value={values[field]} />
            ))}
          </div>
        ) : null}
        {personSpecs(event)
          .filter((spec) => !locked.includes(spec.field))
          .map(textField)}
        <datalist id="entry-title-prefixes">
          <option value="นาย" />
          <option value="นาง" />
          <option value="นางสาว" />
        </datalist>
      </div>

      <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
        <h3 className="text-base font-semibold text-ink sm:col-span-2">การแข่งขัน</h3>
        {event.divisions.length ? (
          <fieldset aria-describedby={divisionError ? "entry-division-error" : undefined} {...block("division", true)}>
            <legend className={fieldLabel}>
              {entryFieldLabels.division}
              <span aria-hidden="true" className="text-danger">
                {" "}*
              </span>
            </legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {event.divisions.map((division) => (
                <label
                  className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 transition has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-600/15 ${
                    divisionError ? "border-danger" : "border-line bg-white hover:border-brand-600"
                  }`}
                  key={division}
                >
                  <input
                    checked={values.division === division}
                    className="size-5 shrink-0 accent-brand-600"
                    name="division"
                    onChange={() => onChange("division", division)}
                    type="radio"
                    value={division}
                  />
                  <span className="min-w-0 text-base font-semibold text-ink">{division}</span>
                </label>
              ))}
            </div>
            {divisionError ? (
              <p className="mt-1 text-sm font-medium text-danger" id="entry-division-error">
                {divisionError}
              </p>
            ) : null}
          </fieldset>
        ) : null}
        {textField({ field: "handicap", hint: "เช่น 18.4 ไม่มีหรือไม่ทราบ เว้นว่างได้", input: { autoComplete: "off" } })}
      </div>
    </div>
  );
}
