"use client";

import { CalendarCheck2, CalendarDays, CalendarX2, Hourglass, X } from "lucide-react";
import { type ReactNode, useState } from "react";

import { type Hh69DayMark, Hh69CalendarFrame, Hh69CalendarLegend } from "@/components/hh69/calendar";
import { Hh69DatePicker, Hh69TimePicker, ValueInput } from "@/components/hh69/pickers";
import { Hh69Required } from "@/components/hh69/admin-ui";
import { fieldHint, fieldLabel } from "@/components/ui/styles";
import { hh69MonthOf, hh69TodayInBangkok } from "@/lib/hh69/calendar";
import {
  hh69BangkokWeekday,
  hh69IsDate,
  hh69PerWeekLabel,
  hh69RoundEvery,
  hh69RoundSessions,
  hh69RoundSkipped,
  hh69RoundWeekdays,
  hh69SessionDate,
  hh69WeekdayOrder,
  hh69WeekdayShort,
} from "@/lib/hh69/series";
import {
  type Hh69Summary,
  hh69AddClock,
  hh69ClockMinutes,
  hh69DateChip,
  hh69DateReadout,
  hh69DateTimeReadout,
  hh69DurationLabel,
  hh69WindowSummary,
} from "@/lib/hh69/when";

/**
 * The date and time parts of the sign-up admin forms, built on the calendar frame and the pickers:
 * the registration window, the no-class days, and when a class group meets (its first session
 * picked on a calendar, the days of the week it meets, and every session of the course numbered).
 */

const toneClass: Record<Hh69Summary["tone"] | "brand", string> = {
  brand: "bg-brand-50 text-brand-700",
  danger: "bg-danger-bg text-danger",
  info: "bg-info-bg text-info",
  neutral: "bg-neutral-bg text-ink-muted",
};

const ALL_HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** A soft pill saying what was picked (or what is wrong). */
export function Hh69Readout({ children, icon: Icon, tone = "brand" }: { children: ReactNode; icon?: typeof CalendarDays; tone?: keyof typeof toneClass }) {
  return (
    <span className={`inline-flex max-w-full items-start gap-1.5 rounded-md px-2 py-1 text-sm font-medium ${toneClass[tone]}`}>
      {Icon ? <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : null}
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/**
 * One moment (opening / closing time): date and time pickers, posted as `name` = "2026-12-01T09:00".
 * Picking a date fills in `defaultTime`; × clears both (empty = no limit).
 */
function MomentField({
  defaultTime,
  disabled,
  emptyText,
  invalid,
  label,
  name,
  onChange,
  value,
}: {
  defaultTime: string;
  disabled: boolean;
  emptyText: string;
  invalid: string | null;
  label: string;
  name: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const [date = "", time = ""] = value ? value.split("T") : [];
  const readout = hh69DateTimeReadout(value);
  return (
    <div className="min-w-0">
      <span className={fieldLabel}>{label}</span>
      <input name={name} type="hidden" value={value} />
      <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_2.75rem] gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_2.75rem]">
        <div className="col-span-2 sm:col-span-1">
          <Hh69DatePicker
            aria-label={`${label} วันที่`}
            disabled={disabled}
            invalid={invalid}
            onChange={(next) => onChange(next ? `${next}T${time || defaultTime}` : "")}
            placeholder="ไม่กำหนด"
            value={date}
          />
        </div>
        <Hh69TimePicker
          aria-label={`${label} เวลา`}
          disabled={disabled || !date}
          hours={ALL_HOURS}
          onChange={(next) => onChange(date ? `${date}T${next}` : "")}
          placeholder="เวลา"
          value={date ? time.slice(0, 5) : ""}
        />
        <button
          aria-label={`ล้าง${label}`}
          className="flex size-11 items-center justify-center rounded-lg border border-line bg-white text-ink-subtle transition hover:border-danger/30 hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
          disabled={disabled || !value}
          onClick={() => onChange("")}
          title="ล้าง"
          type="button"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {/* The boxes already say the picked date and time; only "not set" needs saying. */}
      {readout ? <span className="sr-only">{readout}</span> : <p className="mt-1.5 text-sm text-ink-subtle">{emptyText}</p>}
    </div>
  );
}

/** "เปิดรับ / ปิดรับ" of a cohort with a summary of the window (and a block when it is backwards). */
export function Hh69RegistrationWindow({ closeAt, disabled, openAt }: { closeAt: string; disabled: boolean; openAt: string }) {
  const [open, setOpen] = useState(openAt);
  const [close, setClose] = useState(closeAt);
  const summary = hh69WindowSummary(open, close);
  return (
    <div className="grid gap-3">
      <div className="grid gap-4 lg:grid-cols-2">
        <MomentField
          defaultTime="09:00"
          disabled={disabled}
          emptyText="ไม่กำหนด = เปิดทันทีเมื่อเผยแพร่"
          invalid={null}
          label="เปิดรับ"
          name="openAt"
          onChange={setOpen}
          value={open}
        />
        <MomentField
          defaultTime="17:00"
          disabled={disabled}
          emptyText="ไม่กำหนด = ไม่ปิดเอง"
          invalid={summary.tone === "danger" ? summary.text : null}
          label="ปิดรับ"
          name="closeAt"
          onChange={setClose}
          value={close}
        />
      </div>
      <p aria-live="polite" className="flex flex-wrap items-center gap-2">
        <Hh69Readout icon={Hourglass} tone={summary.tone}>
          {summary.text}
        </Hh69Readout>
        <span className="text-xs text-ink-subtle">เวลาประเทศไทย ใช้เมื่อเลือก &quot;อัตโนมัติตามเวลา&quot;</span>
      </p>
    </div>
  );
}

/** วันงดเรียน: tap days on the calendar to add or remove them; each one is posted as `skipDates`. */
export function Hh69SkipDatesField({ defaultDates, disabled, max }: { defaultDates: string[]; disabled: boolean; max: number }) {
  const [dates, setDates] = useState(() => [...new Set(defaultDates)].sort());
  const today = hh69TodayInBangkok();
  const [month, setMonth] = useState(() => hh69MonthOf(dates.find((date) => date >= today) ?? dates[0] ?? today));
  const [message, setMessage] = useState<string | null>(null);
  const marks: Record<string, Hh69DayMark> = Object.fromEntries(dates.map((date) => [date, { kind: "skip", label: "วันงดเรียน" }]));

  const toggle = (date: string) => {
    setMessage(null);
    if (dates.includes(date)) return setDates(dates.filter((item) => item !== date));
    if (dates.length >= max) return setMessage(`ใส่วันงดเรียนได้ไม่เกิน ${max} วัน`);
    setDates([...dates, date].sort());
  };

  return (
    <div className="min-w-0">
      <p className={fieldLabel}>วันงดเรียน (เช่น วันหยุดนักขัตฤกษ์)</p>
      <div className="mt-1.5 grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <Hh69CalendarFrame
          footer={<Hh69CalendarLegend items={[{ kind: "skip", text: "วันงดเรียน" }, { kind: "today", text: "วันนี้" }]} />}
          marks={marks}
          month={month}
          onMonthChange={setMonth}
          onPick={disabled ? undefined : toggle}
          today={today}
        />
        <div className="min-w-0">
          <p className="text-sm text-ink-muted">แตะวันที่ในปฏิทินเพื่อเพิ่ม แตะอีกครั้งเพื่อเอาออก กลุ่มที่มีเรียนตรงกับวันงดเรียนจะงดวันนั้น แล้วเรียนต่อท้ายจนครบจำนวนครั้ง (จบช้าลง)</p>
          <p className="mt-3 text-sm font-semibold text-ink">
            วันงดเรียน <span className="tabular-nums">{dates.length}</span> วัน
          </p>
          <ul aria-label="วันงดเรียน" className="mt-1.5 flex flex-wrap gap-2">
            {dates.map((date) => (
              <li
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-danger/20 bg-danger-bg pl-3 pr-1 text-sm font-medium tabular-nums text-danger"
                key={date}
              >
                <CalendarX2 aria-hidden="true" className="size-4 shrink-0" />
                <button className="underline-offset-2 hover:underline" onClick={() => setMonth(hh69MonthOf(date))} title="ดูในปฏิทิน" type="button">
                  {hh69DateChip(date)}
                </button>
                <input name="skipDates" type="hidden" value={date} />
                <button
                  aria-label={`เอา ${hh69DateReadout(date)} ออก`}
                  className="flex size-7 items-center justify-center rounded-full transition hover:bg-white disabled:opacity-40"
                  disabled={disabled}
                  onClick={() => toggle(date)}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            ))}
            {!dates.length ? <li className="text-sm text-ink-subtle">ยังไม่มีวันงดเรียน</li> : null}
          </ul>
          {message ? (
            <p aria-live="polite" className="mt-2 text-sm font-medium text-warning">
              {message}
            </p>
          ) : null}
          <span className={fieldHint}>กด &quot;บันทึกโครงการ&quot; เพื่อใช้วันงดเรียนนี้กับทุกกลุ่มเรียน</span>
        </div>
      </div>
    </div>
  );
}

const QUICK_LENGTHS = [60, 90, 120];

/** A group starting on `date` (the times only matter for the length, not for the dates). */
function groupFrom(date: string, start: string, end: string) {
  if (!hh69IsDate(date)) return null;
  const from = hh69ClockMinutes(start) !== null ? start.slice(0, 5) : "12:00";
  const to = hh69ClockMinutes(end) !== null && end.slice(0, 5) > from ? end.slice(0, 5) : from;
  return { ends_at: `${date}T${to}:00+07:00`, starts_at: `${date}T${from}:00+07:00` };
}

/** Weekday (0 = Sunday) of a Bangkok date, or null. */
function weekdayOf(date: string) {
  return hh69IsDate(date) ? hh69BangkokWeekday(`${date}T12:00:00+07:00`) : null;
}

/**
 * When a class group meets (fields date, startTime, endTime, weekdays): pick the first session on
 * the calendar, the days of the week (the first session's day is always on; add more for twice a
 * week, e.g. Monday and Thursday), then the time; the calendar numbers every session of the course
 * (1 … N, no-class days crossed out) and the summary lists them.
 */
export function Hh69GroupWhen({
  defaultDate,
  defaultEnd,
  defaultStart,
  defaultWeekdays,
  disabled,
  sessionCount,
  skipDates,
}: {
  defaultDate: string;
  defaultEnd: string;
  defaultStart: string;
  defaultWeekdays: readonly number[];
  disabled: boolean;
  sessionCount: number;
  skipDates: string[];
}) {
  const today = hh69TodayInBangkok();
  const [date, setDate] = useState(defaultDate);
  const [start, setStart] = useState(defaultStart);
  const [end, setEnd] = useState(defaultEnd);
  // Days ticked besides the first session's own day, which follows the date picked.
  const [extraDays, setExtraDays] = useState(() => defaultWeekdays.filter((day) => day !== weekdayOf(defaultDate)));
  const [month, setMonth] = useState(() => hh69MonthOf(hh69IsDate(defaultDate) ? defaultDate : today));

  const startMin = hh69ClockMinutes(start);
  const endMin = hh69ClockMinutes(end);
  const backwards = startMin !== null && endMin !== null && endMin <= startMin;
  const firstDay = weekdayOf(date);
  const weekdays = hh69RoundWeekdays({ starts_at: hh69IsDate(date) ? `${date}T12:00:00+07:00` : "", weekdays: extraDays });
  const base = groupFrom(date, start, end);
  const group = base ? { ...base, weekdays } : null;
  const schedule = { session_count: sessionCount, skip_dates: skipDates };
  const sessions = group ? hh69RoundSessions(group, schedule) : [];
  const skipped = group ? hh69RoundSkipped(group, schedule) : [];
  const marks: Record<string, Hh69DayMark> = Object.fromEntries([
    ...skipDates.map((skip) => [skip, { kind: "skip", label: "วันงดเรียน" }] as const),
    ...sessions.map((session) => [session.date, { kind: "session", label: `ครั้งที่ ${session.index}` }] as const),
  ]);
  const toggleDay = (day: number) => setExtraDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]));

  return (
    <div className="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <p className={fieldLabel}>
          วันเรียนครั้งแรก
          <Hh69Required />
        </p>
        <div className="relative mt-1.5">
          <Hh69CalendarFrame
            footer={
              <Hh69CalendarLegend
                items={[
                  { kind: "selected", text: "ครั้งแรก" },
                  { kind: "session", text: "ครั้งถัดไป" },
                  { kind: "skip", text: "งดเรียน" },
                  { kind: "today", text: "วันนี้" },
                ]}
              />
            }
            marks={marks}
            month={month}
            onMonthChange={setMonth}
            onPick={disabled ? undefined : setDate}
            selected={hh69IsDate(date) ? date : null}
            today={today}
          />
          <ValueInput name="date" required value={date} />
        </div>
      </div>

      <div className="grid min-w-0 content-start gap-4">
        <div className="min-w-0">
          <p className={fieldLabel} id="hh69-group-days">
            เรียนวันไหนบ้างในแต่ละสัปดาห์
          </p>
          <div aria-labelledby="hh69-group-days" className="mt-1.5 flex flex-wrap gap-1.5" role="group">
            {hh69WeekdayOrder.map((day) => {
              const first = day === firstDay;
              const on = weekdays.includes(day);
              return (
                <button
                  aria-pressed={on}
                  className={`h-10 rounded-full border px-3 text-sm font-semibold transition disabled:cursor-not-allowed ${
                    on ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-ink-muted hover:border-brand-600 hover:text-brand-600"
                  } ${disabled ? "opacity-60" : ""}`}
                  disabled={disabled || first}
                  key={day}
                  onClick={() => toggleDay(day)}
                  title={first ? "วันของครั้งแรก" : undefined}
                  type="button"
                >
                  {hh69WeekdayShort[day]}
                </button>
              );
            })}
          </div>
          {weekdays.map((day) => (
            <input key={day} name="weekdays" type="hidden" value={day} />
          ))}
          <span className={fieldHint}>
            {firstDay === null
              ? "แตะวันเรียนครั้งแรกในปฏิทินก่อน วันนั้นจะถูกเลือกให้เอง"
              : "วันของครั้งแรกเลือกไว้ให้แล้ว เลือกวันเพิ่มถ้าเรียนมากกว่าสัปดาห์ละครั้ง เช่น จันทร์กับพฤหัสบดี (เวลาเดียวกันทุกวัน)"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <span className={fieldLabel}>
              เวลาเริ่ม
              <Hh69Required />
            </span>
            <div className="mt-1.5">
              <Hh69TimePicker aria-label="เวลาเริ่ม" disabled={disabled} name="startTime" onChange={setStart} required value={start} />
            </div>
          </div>
          <div className="min-w-0">
            <span className={fieldLabel}>
              เวลาเลิก
              <Hh69Required />
            </span>
            <div className="mt-1.5">
              <Hh69TimePicker
                aria-label="เวลาเลิก"
                disabled={disabled}
                invalid={backwards ? "เวลาเลิกต้องหลังเวลาเริ่ม" : null}
                name="endTime"
                onChange={setEnd}
                required
                value={end}
              />
            </div>
          </div>
        </div>
        {startMin !== null ? (
          <div className="-mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-ink-subtle">เรียนครั้งละ</span>
            {QUICK_LENGTHS.map((minutes) => {
              const target = hh69AddClock(start, minutes);
              if (!target) return null;
              const active = target === end.slice(0, 5);
              return (
                <button
                  aria-pressed={active}
                  className={`h-8 rounded-full border px-3 text-xs font-semibold transition disabled:opacity-40 ${
                    active ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-brand-600 hover:border-brand-600 hover:bg-brand-50"
                  }`}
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

        <div aria-live="polite" className={`rounded-xl border p-4 ${backwards ? "border-danger/30 bg-danger-bg" : "border-brand-600/20 bg-brand-50"}`}>
          {backwards ? (
            <p className="text-sm font-semibold text-danger">เวลาเลิกต้องหลังเวลาเริ่ม</p>
          ) : !sessions.length ? (
            <p className="flex items-start gap-2 text-sm text-brand-700">
              <CalendarCheck2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              แตะวันเรียนครั้งแรกในปฏิทิน ระบบจะนับให้ครบ {sessionCount} ครั้ง ตามวันเรียนที่เลือก
            </p>
          ) : (
            <>
              <p className="text-lg font-semibold text-brand-700">
                {group ? hh69RoundEvery(group) : ""}
                {startMin !== null && endMin !== null ? (
                  <span className="tabular-nums">
                    {" "}
                    {start.slice(0, 5)}–{end.slice(0, 5)} น.
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 text-sm text-ink">
                เรียน <span className="font-semibold tabular-nums">{sessions.length}</span> ครั้ง {hh69PerWeekLabel(weekdays.length)}
                {startMin !== null && endMin !== null ? ` ครั้งละ ${hh69DurationLabel(endMin - startMin)}` : ""} · ครั้งแรก{" "}
                <span className="font-medium">{hh69SessionDate(sessions[0].date, { year: true })}</span> · ครั้งสุดท้าย{" "}
                <span className="font-medium">{hh69SessionDate(sessions[sessions.length - 1].date, { year: true })}</span>
              </p>
              <ol className="mt-3 grid grid-cols-2 gap-1.5 text-sm sm:grid-cols-3 xl:grid-cols-5">
                {sessions.map((session) => (
                  <li className="flex items-center gap-1.5 rounded-md bg-white px-2 py-1 tabular-nums ring-1 ring-brand-600/15" key={session.index}>
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[0.6875rem] font-semibold text-white">
                      {session.index}
                    </span>
                    <span className="truncate">{hh69DateChip(session.date)}</span>
                  </li>
                ))}
              </ol>
              {skipped.length ? (
                <p className="mt-2 text-xs text-danger">
                  งดเรียน {skipped.map((skip) => hh69SessionDate(skip, { year: true })).join(", ")}{" "}
                  {weekdays.length > 1 ? `จึงเรียนต่อท้ายจนครบ ${sessionCount} ครั้ง` : `จึงจบช้าลง ${skipped.length} สัปดาห์`}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
