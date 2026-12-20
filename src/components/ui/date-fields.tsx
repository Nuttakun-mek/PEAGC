"use client";

import { type ReactNode, useState } from "react";

import { Hh69DatePicker, Hh69TimePicker } from "@/components/hh69/pickers";
import { fieldHint, fieldLabel } from "@/components/ui/styles";
import { hh69AddClock, hh69ClockMinutes, hh69DurationLabel } from "@/lib/hh69/when";

/**
 * Date and time fields of every form: a label plus the club's own calendar / clock pickers (Thai
 * dates, 24-hour clock). They post the same values as the browser's date and time inputs
 * ("2026-12-22", "17:30", "2026-12-22T17:30"), so the server actions do not change. Boxes are as
 * wide as the text they hold. Each field is its own label block: do not wrap it in a <label>.
 */

type BaseProps = {
  defaultValue?: string | null;
  disabled?: boolean;
  hint?: ReactNode;
  label: string;
  /** hide the label on screen (read out only), e.g. in a toolbar */
  labelHidden?: boolean;
  name: string;
  required?: boolean;
  size?: "md" | "sm";
};

const ALL_HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function FieldFrame({ children, hidden, hint, label, required, width }: { children: ReactNode; hidden?: boolean; hint?: ReactNode; label: string; required?: boolean; width: string }) {
  return (
    <div className={`w-full min-w-0 ${width}`}>
      {hidden ? null : (
        <span className={fieldLabel}>
          {label}
          {required ? <span aria-hidden="true"> *</span> : null}
        </span>
      )}
      <div className={hidden ? "" : "mt-1.5"}>{children}</div>
      {hint ? <span className={fieldHint}>{hint}</span> : null}
    </div>
  );
}

/** One date. `clearable` when the field may be left empty. */
export function DateField({ clearable, defaultValue, disabled, hint, label, labelHidden, max, min, name, placeholder, required, size }: BaseProps & { clearable?: boolean; max?: string; min?: string; placeholder?: string }) {
  const [value, setValue] = useState(defaultValue?.slice(0, 10) ?? "");
  return (
    <FieldFrame hidden={labelHidden} hint={hint} label={label} required={required} width="sm:max-w-52">
      <Hh69DatePicker aria-label={label} clearable={clearable ?? !required} disabled={disabled} max={max} min={min} name={name} onChange={setValue} placeholder={placeholder} required={required} short size={size} value={value} />
    </FieldFrame>
  );
}

/** One time. `anyMinute` for tee times (07:08). */
export function TimeField({ anyMinute, defaultValue, disabled, hint, label, labelHidden, name, required, size }: BaseProps & { anyMinute?: boolean }) {
  const [value, setValue] = useState(defaultValue?.slice(0, 5) ?? "");
  return (
    <FieldFrame hidden={labelHidden} hint={hint} label={label} required={required} width="sm:max-w-40">
      <Hh69TimePicker anyMinute={anyMinute} aria-label={label} disabled={disabled} name={name} onChange={setValue} required={required} size={size} value={value} />
    </FieldFrame>
  );
}

/** A moment, posted as "YYYY-MM-DDTHH:MM" (Bangkok wall time) like datetime-local. Empty = not set. */
export function DateTimeField({ defaultTime = "09:00", defaultValue, disabled, hint, label, labelHidden, name, required, size }: BaseProps & { defaultTime?: string }) {
  const [value, setValue] = useState(defaultValue?.slice(0, 16) ?? "");
  const [date = "", time = ""] = value.split("T");
  return (
    <FieldFrame hidden={labelHidden} hint={hint} label={label} required={required} width="sm:max-w-96">
      <input name={name} type="hidden" value={value} />
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-2">
        <Hh69DatePicker aria-label={`${label} วันที่`} clearable={!required} disabled={disabled} onChange={(next) => setValue(next ? `${next}T${time || defaultTime}` : "")} required={required} short size={size} value={date} />
        <Hh69TimePicker anyMinute aria-label={`${label} เวลา`} disabled={disabled || !date} hours={ALL_HOURS} onChange={(next) => setValue(date ? `${date}T${next}` : "")} placeholder="เวลา" size={size} value={date ? time : ""} />
      </div>
    </FieldFrame>
  );
}

const LENGTHS = [60, 90, 120];

/** Start and end of one class. Picking a start keeps the length (1 hour at first); a backwards range is said under the boxes. */
export function TimeRangeField({
  defaultEnd,
  defaultStart,
  disabled,
  endName = "endTime",
  size,
  startName = "startTime",
}: {
  defaultEnd?: string | null;
  defaultStart?: string | null;
  disabled?: boolean;
  endName?: string;
  size?: "md" | "sm";
  startName?: string;
}) {
  const [start, setStart] = useState(defaultStart?.slice(0, 5) ?? "");
  const [end, setEnd] = useState(defaultEnd?.slice(0, 5) ?? (defaultStart ? hh69AddClock(defaultStart, 60) : ""));
  const from = hh69ClockMinutes(start);
  const to = hh69ClockMinutes(end);
  const length = from !== null && to !== null && to > from ? to - from : 60;
  const backwards = from !== null && to !== null && to <= from;
  return (
    <div className="min-w-0">
      <div className="grid max-w-[21rem] grid-cols-2 gap-2">
        <FieldFrame label="เวลาเริ่ม" required width="">
          <Hh69TimePicker
            aria-label="เวลาเริ่ม"
            disabled={disabled}
            name={startName}
            onChange={(next) => {
              setStart(next);
              setEnd(hh69AddClock(next, length) || end);
            }}
            required
            size={size}
            value={start}
          />
        </FieldFrame>
        <FieldFrame label="เวลาเลิก" required width="">
          <Hh69TimePicker aria-label="เวลาเลิก" disabled={disabled} invalid={backwards ? "เวลาเลิกต้องหลังเวลาเริ่ม" : null} name={endName} onChange={setEnd} required size={size} value={end} />
        </FieldFrame>
      </div>
      {backwards ? (
        <p className="mt-1.5 text-sm font-medium text-danger" role="alert">
          เวลาเลิกต้องหลังเวลาเริ่ม
        </p>
      ) : from !== null ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="ความยาวคาบ">
          {LENGTHS.map((minutes) => {
            const target = hh69AddClock(start, minutes);
            if (!target) return null;
            const active = target === end;
            return (
              <button
                aria-pressed={active}
                className={`h-8 rounded-full border px-3 text-xs font-semibold transition disabled:opacity-40 ${active ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-ink-muted hover:border-brand-600 hover:text-brand-600"}`}
                disabled={disabled}
                key={minutes}
                onClick={() => setEnd(target)}
                type="button"
              >
                {hh69DurationLabel(minutes)}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
