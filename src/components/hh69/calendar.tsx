"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import {
  HH69_WEEKDAY_HEADS,
  type Hh69Month,
  hh69AddDaysTo,
  hh69AddMonths,
  hh69MonthGrid,
  hh69MonthOf,
  hh69MonthTitle,
  hh69SameMonth,
  hh69SpokenDate,
  hh69TodayInBangkok,
} from "@/lib/hh69/calendar";
import { hh69SeriesSessions } from "@/lib/hh69/series";

/**
 * A month in a frame, like a Thai wall calendar: Thai month name, Buddhist-era year (with the
 * Christian-era year beside it to check against other calendars), Sunday first and in red, today
 * circled in gold. Days can carry a mark: a session of a class group (numbered), or a no-class day.
 * With `onPick` the days are buttons (arrow keys move, Page Up/Down change month); without it the
 * frame is read-only.
 */

export type Hh69DayMark = { kind: "session" | "skip"; label?: string };

export function Hh69CalendarFrame({
  footer,
  isDisabled,
  marks = {},
  month,
  onMonthChange,
  onPick,
  selected = null,
  today,
}: {
  footer?: ReactNode;
  isDisabled?: (date: string) => boolean;
  marks?: Record<string, Hh69DayMark>;
  month: Hh69Month;
  onMonthChange: (month: Hh69Month) => void;
  onPick?: (date: string) => void;
  selected?: string | null;
  today: string;
}) {
  const weeks = hh69MonthGrid(month);
  const inMonth = (date: string) => hh69SameMonth(hh69MonthOf(date), month);
  const [focusDate, setFocusDate] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const wantFocus = useRef(false);
  // The day that takes Tab: the one moved to with the arrows, else the picked day, else today, else the 1st.
  const tabDate =
    focusDate && inMonth(focusDate)
      ? focusDate
      : selected && inMonth(selected)
        ? selected
        : inMonth(today)
          ? today
          : (weeks.flat().find((day) => day.inMonth)?.date ?? weeks[0][0].date);

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${tabDate}"]`)?.focus();
  }, [tabDate]);

  const moveTo = (date: string) => {
    wantFocus.current = true;
    setFocusDate(date);
    if (!inMonth(date)) onMonthChange(hh69MonthOf(date));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = { ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7 };
    if (event.key in steps) {
      event.preventDefault();
      moveTo(hh69AddDaysTo(tabDate, steps[event.key]));
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      const target = hh69AddMonths(month, event.key === "PageUp" ? -1 : 1);
      const day = Math.min(Number(tabDate.slice(8, 10)), 28);
      moveTo(`${target.year}-${String(target.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
    }
  };

  const navButton =
    "flex size-11 items-center justify-center rounded-lg sm:h-9 sm:w-8 text-brand-600 transition hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40";

  return (
    <div className="w-full rounded-xl border border-line bg-white p-3 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <span className="flex">
          <button aria-label="ปีก่อน" className={navButton} onClick={() => onMonthChange(hh69AddMonths(month, -12))} type="button">
            <ChevronsLeft aria-hidden="true" className="size-4" />
          </button>
          <button aria-label="เดือนก่อน" className={navButton} onClick={() => onMonthChange(hh69AddMonths(month, -1))} type="button">
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
        </span>
        <p aria-live="polite" className="text-center leading-tight">
          <span className="block text-base font-semibold text-ink">{hh69MonthTitle(month)}</span>
          <span className="block text-xs tabular-nums text-ink-subtle">ค.ศ. {month.year}</span>
        </p>
        <span className="flex">
          <button aria-label="เดือนถัดไป" className={navButton} onClick={() => onMonthChange(hh69AddMonths(month, 1))} type="button">
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
          <button aria-label="ปีถัดไป" className={navButton} onClick={() => onMonthChange(hh69AddMonths(month, 12))} type="button">
            <ChevronsRight aria-hidden="true" className="size-4" />
          </button>
        </span>
      </div>

      <div aria-label={hh69MonthTitle(month)} className="mt-2" onKeyDown={onPick ? onKeyDown : undefined} ref={gridRef} role="grid">
        <div className="grid grid-cols-7 gap-1 border-b border-line pb-1" role="row">
          {HH69_WEEKDAY_HEADS.map((head, index) => (
            <span
              aria-label={head.long}
              className={`py-1 text-center text-xs font-semibold ${index === 0 ? "text-danger" : "text-ink-muted"}`}
              key={head.short}
              role="columnheader"
            >
              {head.short}
            </span>
          ))}
        </div>
        <div className="mt-1 grid gap-1">
          {weeks.map((week) => (
            <div className="grid grid-cols-7 gap-1" key={week[0].date} role="row">
              {week.map((day) => {
                const mark = marks[day.date];
                const isSelected = day.date === selected;
                const isToday = day.date === today;
                const disabled = !onPick || Boolean(isDisabled?.(day.date));
                const tone = isSelected
                  ? "bg-brand-600 font-semibold text-white shadow-sm"
                  : mark?.kind === "session"
                    ? "bg-brand-50 font-semibold text-brand-700 ring-1 ring-inset ring-brand-600/25"
                    : mark?.kind === "skip"
                      ? "bg-danger-bg font-medium text-danger line-through decoration-2"
                      : !day.inMonth
                        ? "text-ink-subtle/45"
                        : day.weekday === 0
                          ? "text-danger"
                          : "text-ink";
                const label = [hh69SpokenDate(day.date), isToday ? "วันนี้" : "", mark?.label ?? ""].filter(Boolean).join(" · ");
                const content = (
                  <>
                    <span className="tabular-nums">{day.day}</span>
                    {mark?.label && mark.kind === "session" ? (
                      <span className={`absolute right-1 top-0.5 text-[0.625rem] leading-none tabular-nums ${isSelected ? "text-white/85" : "text-brand-600/80"}`}>
                        {mark.label.replace(/\D+/g, "")}
                      </span>
                    ) : null}
                    {isToday && !isSelected ? <span aria-hidden="true" className="absolute inset-1 rounded-md ring-2 ring-gold-500" /> : null}
                  </>
                );
                return (
                  <div className="flex" key={day.date} role="gridcell">
                    {onPick ? (
                      <button
                        aria-label={label}
                        aria-pressed={isSelected}
                        className={`relative flex h-11 w-full items-center sm:h-10 justify-center rounded-lg text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/60 disabled:cursor-not-allowed disabled:opacity-40 ${tone} ${
                          !isSelected && !disabled ? "hover:bg-brand-50 hover:text-brand-700" : ""
                        }`}
                        data-date={day.date}
                        disabled={disabled}
                        onClick={() => {
                          setFocusDate(day.date);
                          onPick(day.date);
                        }}
                        tabIndex={day.date === tabDate ? 0 : -1}
                        type="button"
                      >
                        {content}
                      </button>
                    ) : (
                      <span aria-label={label} className={`relative flex h-9 w-full items-center justify-center rounded-lg text-sm ${tone}`} role="img">
                        {content}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {footer ? <div className="mt-3 border-t border-line pt-3">{footer}</div> : null}
    </div>
  );
}

/** Small legend chips under a calendar. */
export function Hh69CalendarLegend({ items }: { items: { kind: "selected" | "session" | "skip" | "today"; text: string }[] }) {
  const swatch: Record<(typeof items)[number]["kind"], string> = {
    selected: "bg-brand-600",
    session: "bg-brand-50 ring-1 ring-inset ring-brand-600/25",
    skip: "bg-danger-bg ring-1 ring-inset ring-danger/30",
    today: "bg-white ring-2 ring-inset ring-gold-500",
  };
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
      {items.map((item) => (
        <li className="flex items-center gap-1.5" key={item.kind}>
          <span aria-hidden="true" className={`size-3.5 rounded ${swatch[item.kind]}`} />
          {item.text}
        </li>
      ))}
    </ul>
  );
}

/** Read-only calendar of one class group's sessions (numbered), opening on its first month. */
export function Hh69SessionsCalendar({
  endsAt,
  sessionCount,
  skipDates,
  startsAt,
  weekdays,
}: {
  endsAt: string;
  sessionCount: number;
  skipDates: string[];
  startsAt: string;
  weekdays?: number[];
}) {
  const sessions = hh69SeriesSessions({ ends_at: endsAt, starts_at: startsAt, weekdays }, sessionCount, skipDates);
  const today = hh69TodayInBangkok();
  const [month, setMonth] = useState(() => hh69MonthOf(sessions[0]?.date ?? today));
  const marks: Record<string, Hh69DayMark> = Object.fromEntries([
    ...skipDates.map((skip) => [skip, { kind: "skip", label: "วันงดเรียน" }] as const),
    ...sessions.map((session) => [session.date, { kind: "session", label: `ครั้งที่ ${session.index}` }] as const),
  ]);
  return (
    <div className="w-full max-w-[20rem]">
      <Hh69CalendarFrame
        footer={<Hh69CalendarLegend items={[{ kind: "session", text: "วันเรียน" }, { kind: "skip", text: "งดเรียน" }, { kind: "today", text: "วันนี้" }]} />}
        marks={marks}
        month={month}
        onMonthChange={setMonth}
        today={today}
      />
    </div>
  );
}
