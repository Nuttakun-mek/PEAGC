"use client";

import { CalendarDays, ChevronDown, Clock } from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { type Hh69DayMark, Hh69CalendarFrame } from "@/components/hh69/calendar";
import { buttonClass } from "@/components/ui/styles";
import { hh69MonthOf, hh69TodayInBangkok } from "@/lib/hh69/calendar";
import { hh69IsDate } from "@/lib/hh69/series";
import { HH69_PICKER_HOURS, HH69_PICKER_MINUTES, hh69Clock, hh69ClockMinutes, hh69DateChip, hh69DateReadout } from "@/lib/hh69/when";

/**
 * Date and time pickers of the sign-up admin: a box that looks like the other inputs and opens a
 * calendar or clock frame below it. The value is posted by an input under the box (same name and
 * format as before: "2026-12-16", "17:30"), which also carries `required` and custom validity, so
 * the browser still stops a form that is missing a date or time and points at this box.
 */

const triggerClass =
  "flex w-full items-center gap-2 rounded-lg border border-line bg-white px-3 text-left text-ink transition hover:border-brand-600/60 focus-visible:border-brand-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/10 disabled:cursor-not-allowed disabled:bg-canvas disabled:opacity-70 data-[invalid=true]:border-danger data-[invalid=true]:ring-4 data-[invalid=true]:ring-danger/10";

const EVERY_FIVE = Array.from({ length: 12 }, (_, index) => index * 5);
const boxHeight = { md: "h-11", sm: "h-10" };

/** Open state with closing on Escape and on a click outside. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        // Only the popover closes, not a dialog it sits in.
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  return { close, open, rootRef, setOpen, triggerRef };
}

/** The posted value: an input the browser validates (required / custom message) but nobody sees. */
/** (The browser fires `invalid` on every empty field at once, so the popovers are not opened from here.) */
export function ValueInput({ invalid, name, required, value }: { invalid?: string | null; name?: string; required?: boolean; value: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.setCustomValidity(invalid ?? ""), [invalid]);
  return (
    <input
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0"
      name={name}
      onChange={() => undefined}
      ref={ref}
      required={required}
      tabIndex={-1}
      value={value}
    />
  );
}

/** Popover panel under the box, moved sideways when it would stick out of the screen or the side panel it sits in. */
function Panel({ children, id, label }: { children: ReactNode; id: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const gap = 12;
    const rect = panel.getBoundingClientRect();
    const frame = panel.closest('dialog, [role="dialog"][aria-modal="true"]')?.getBoundingClientRect();
    const right = Math.min(frame?.right ?? Infinity, document.documentElement.clientWidth) - gap;
    const left = Math.max(frame?.left ?? 0, 0) + gap;
    const shift = Math.max(left - rect.left, Math.min(0, right - rect.right));
    if (shift) panel.style.marginLeft = `${shift}px`;
    panel.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div
      aria-label={label}
      className="absolute left-0 top-full z-40 mt-2 w-[20rem] max-w-[calc(100vw-2rem)]"
      id={id}
      ref={ref}
      role="dialog"
    >
      {children}
    </div>
  );
}

/** Pick a date from a calendar frame. Shows "พุธ 16 ธันวาคม 2569" once picked. */
export function Hh69DatePicker({
  "aria-label": ariaLabel,
  clearable = false,
  disabled,
  invalid,
  marks,
  max,
  min,
  name,
  onChange,
  placeholder = "เลือกวันที่",
  required,
  short = false,
  size = "md",
  value,
}: {
  "aria-label": string;
  clearable?: boolean;
  disabled?: boolean;
  invalid?: string | null;
  marks?: Record<string, Hh69DayMark>;
  max?: string;
  min?: string;
  name?: string;
  onChange: (date: string) => void;
  placeholder?: string;
  required?: boolean;
  /** "จ. 22 ธ.ค. 69" instead of the long date, for narrow boxes */
  short?: boolean;
  size?: "md" | "sm";
  value: string;
}) {
  const { close, open, rootRef, setOpen, triggerRef } = usePopover();
  const today = hh69TodayInBangkok();
  const [month, setMonth] = useState(() => hh69MonthOf(hh69IsDate(value) ? value : today));
  const panelId = useId();
  const readout = short ? hh69DateChip(value) : hh69DateReadout(value);
  const outOfRange = (date: string) => Boolean((min && date < min) || (max && date > max));

  const toggle = () => {
    if (!open) setMonth(hh69MonthOf(hh69IsDate(value) ? value : today));
    setOpen(!open);
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        aria-controls={panelId}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-invalid={invalid ? true : undefined}
        aria-label={`${ariaLabel}${readout ? ` ${readout}` : ""}`}
        className={`${triggerClass} ${boxHeight[size]} ${short ? "text-[0.9375rem]" : ""}`}
        disabled={disabled}
        onClick={toggle}
        ref={triggerRef}
        type="button"
      >
        <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-brand-600" />
        <span className={`min-w-0 flex-1 truncate ${readout ? "font-medium" : "text-ink-subtle"}`}>{readout || placeholder}</span>
        {short ? null : <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-ink-subtle transition ${open ? "rotate-180" : ""}`} />}
      </button>
      <ValueInput invalid={invalid} name={name} required={required} value={value} />
      {open ? (
        <Panel id={panelId} label={ariaLabel}>
          <Hh69CalendarFrame
            footer={
              <div className="flex items-center justify-between gap-2">
                <button
                  className={buttonClass("ghost", "sm")}
                  disabled={outOfRange(today)}
                  onClick={() => {
                    onChange(today);
                    close();
                  }}
                  type="button"
                >
                  วันนี้
                </button>
                {clearable && value ? (
                  <button
                    className={buttonClass("ghost", "sm")}
                    onClick={() => {
                      onChange("");
                      close();
                    }}
                    type="button"
                  >
                    ล้าง
                  </button>
                ) : null}
              </div>
            }
            isDisabled={outOfRange}
            marks={marks}
            month={month}
            onMonthChange={setMonth}
            onPick={(date) => {
              onChange(date);
              close();
            }}
            selected={hh69IsDate(value) ? value : null}
            today={today}
          />
        </Panel>
      ) : null}
    </div>
  );
}

/** Pick a time: hours as a grid, then minutes (15-minute steps). Shows "17:30 น." once picked. */
export function Hh69TimePicker({
  "aria-label": ariaLabel,
  anyMinute = false,
  disabled,
  hours = HH69_PICKER_HOURS,
  invalid,
  name,
  onChange,
  placeholder = "เลือกเวลา",
  required,
  size = "md",
  value,
}: {
  "aria-label": string;
  /** tee times run every few minutes (07:08): minutes by fives plus a box to type any minute */
  anyMinute?: boolean;
  disabled?: boolean;
  hours?: readonly number[];
  invalid?: string | null;
  name?: string;
  onChange: (time: string) => void;
  placeholder?: string;
  required?: boolean;
  size?: "md" | "sm";
  value: string;
}) {
  const { close, open, rootRef, setOpen, triggerRef } = usePopover();
  const panelId = useId();
  const minutes = hh69ClockMinutes(value);
  const hour = minutes === null ? null : Math.floor(minutes / 60);
  const minute = minutes === null ? null : minutes % 60;
  const cell = (on: boolean) =>
    `h-10 rounded-lg text-sm font-semibold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/60 disabled:cursor-not-allowed disabled:opacity-40 ${
      on ? "bg-brand-600 text-white shadow-sm" : "bg-canvas text-ink hover:bg-brand-50 hover:text-brand-700"
    }`;

  return (
    <div className="relative" ref={rootRef}>
      <button
        aria-controls={panelId}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-invalid={invalid ? true : undefined}
        aria-label={`${ariaLabel}${minutes !== null ? ` ${value.slice(0, 5)} น.` : ""}`}
        className={`${triggerClass} ${boxHeight[size]}`}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        ref={triggerRef}
        type="button"
      >
        <Clock aria-hidden="true" className="size-4 shrink-0 text-brand-600" />
        <span className={`min-w-0 flex-1 truncate tabular-nums ${minutes !== null ? "font-medium" : "text-ink-subtle"}`}>
          {minutes !== null ? `${value.slice(0, 5)} น.` : placeholder}
        </span>
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-ink-subtle transition ${open ? "rotate-180" : ""}`} />
      </button>
      <ValueInput invalid={invalid} name={name} required={required} value={minutes !== null ? value.slice(0, 5) : ""} />
      {open ? (
        <Panel id={panelId} label={ariaLabel}>
          <div className="rounded-xl border border-line bg-white p-3 shadow-card">
            <p className="text-center text-h3 font-semibold tabular-nums text-ink">{minutes !== null ? `${value.slice(0, 5)} น.` : "--:-- น."}</p>
            <p className="mt-2 text-xs font-semibold text-ink-muted">ชั่วโมง</p>
            <div className="mt-1 grid grid-cols-6 gap-1">
              {hours.map((item) => (
                <button
                  aria-label={`${item} นาฬิกา`}
                  aria-pressed={hour === item}
                  className={cell(hour === item)}
                  key={item}
                  onClick={() => onChange(hh69Clock(item, minute ?? 0))}
                  type="button"
                >
                  {String(item).padStart(2, "0")}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs font-semibold text-ink-muted">นาที</p>
            <div className={`mt-1 grid gap-1 ${anyMinute ? "grid-cols-6" : "grid-cols-4"}`}>
              {(anyMinute ? EVERY_FIVE : HH69_PICKER_MINUTES).map((item) => (
                <button
                  aria-label={`${item} นาที`}
                  aria-pressed={minute === item}
                  className={cell(minute === item)}
                  disabled={hour === null}
                  key={item}
                  onClick={() => {
                    onChange(hh69Clock(hour ?? 0, item));
                    close();
                  }}
                  type="button"
                >
                  :{String(item).padStart(2, "0")}
                </button>
              ))}
            </div>
            {anyMinute ? (
              <label className="mt-2 flex items-center gap-2 text-sm text-ink-muted">
                หรือพิมพ์นาที
                <input
                  className="h-10 w-20 rounded-lg border border-line px-3 tabular-nums text-ink"
                  disabled={hour === null}
                  inputMode="numeric"
                  max={59}
                  min={0}
                  onChange={(event) => {
                    const next = Math.trunc(Number(event.target.value));
                    if (next >= 0 && next < 60) onChange(hh69Clock(hour ?? 0, next));
                  }}
                  type="number"
                  value={minute ?? ""}
                />
              </label>
            ) : null}
            <p className="mt-2 text-xs text-ink-subtle">{hour === null ? "เลือกชั่วโมงก่อน แล้วเลือกนาที" : "เลือกนาทีเพื่อปิดหน้าต่างนี้"}</p>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
