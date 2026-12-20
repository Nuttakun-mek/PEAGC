"use client";

import { CalendarX2, Loader2, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { type SlotPreview, generateLessonSlots, previewLessonSlots } from "@/app/admin/lessons/actions";
import { Hh69DatePicker, Hh69TimePicker } from "@/components/hh69/pickers";
import { OpenNowOption, Required, RescheduleFields, SchemaField, TargetFields, UnitInput } from "@/components/lessons-admin-fields";
import { LessonsAdminCoachPicker, LessonsAdminVenuePicker, type PickerCoach, type PickerVenue } from "@/components/lessons-admin-pickers";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card, fieldInput, fieldLabel } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69AddClock, hh69ClockMinutes, hh69DateChip } from "@/lib/hh69/when";
import { appIcons } from "@/lib/icons";
import { suggestedCapacity } from "@/lib/lessons/admin";
import { type BookingPhase, MAX_GENERATED_SLOTS, addDays } from "@/lib/lessons/booking";
import { thaiWeekdaysShort } from "@/lib/lessons/calendar";

export type GeneratorProgram = {
  coach_name: string | null;
  default_coach_id?: string | null;
  default_venue_id?: string | null;
  id: string;
  name: string;
};

type TimeRow = { end: string; id: number; start: string };

/** Monday first, like the calendar. */
const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];
const WEEKS = [4, 8, 12];
const PREVIEW_DELAY_MS = 350;

const rowProblem = (row: TimeRow) => {
  const from = hh69ClockMinutes(row.start);
  const to = hh69ClockMinutes(row.end);
  return from !== null && to !== null && to <= from ? "เวลาเลิกต้องหลังเวลาเริ่ม" : null;
};

/**
 * สร้างตารางเรียน: course, days of the week, time ranges, dates, skip dates, coach and seats on one
 * screen. Every round it would add is listed beside the form as the admin types, with the rounds
 * that clash marked (the server checks them against the calendar); one button adds them all.
 * The name, the venue and the rest come from the course unless changed under "ตั้งค่าเพิ่มเติม".
 */
export function LessonsAdminGenerator({
  booking,
  bypass,
  coaches,
  cutoffHours,
  programs,
  today,
  v2,
  venues,
}: {
  booking: { openAt: string | null; phase: BookingPhase };
  /** preview mode: everything works except the final save */
  bypass: boolean;
  coaches: PickerCoach[];
  cutoffHours: number;
  programs: GeneratorProgram[];
  today: string;
  v2: boolean;
  venues: PickerVenue[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const requestRef = useRef(0);
  const nextRow = useRef(1);
  const [programId, setProgramId] = useState(programs[0]?.id ?? "");
  const program = programs.find((item) => item.id === programId);
  const courseVenue = venues.find((venue) => venue.id === program?.default_venue_id && venue.status === "active");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [rows, setRows] = useState<TimeRow[]>([{ end: "18:00", id: 0, start: "17:00" }]);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 27));
  const [skipDates, setSkipDates] = useState<string[]>([]);
  const [coachId, setCoachId] = useState(program?.default_coach_id ?? "");
  const [place, setPlace] = useState(courseVenue?.id ?? "");
  const [capacity, setCapacity] = useState<number | "">(suggestedCapacity(courseVenue));
  const [preview, setPreview] = useState<{ key: string; result: SlotPreview } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const AddIcon = appIcons.add;

  const timeRanges = rows.filter((row) => row.start && row.end).map((row) => `${row.start}-${row.end}`).join(", ");
  const problem = !weekdays.length
    ? "เลือกวันที่มีเรียน แล้วรายการรอบจะแสดงที่นี่"
    : rows.some((row) => !row.start || !row.end)
      ? "เลือกเวลาให้ครบทุกช่วง"
      : rows.some(rowProblem)
        ? "เวลาเลิกต้องหลังเวลาเริ่ม"
        : to < from
          ? "วันสุดท้ายต้องไม่ก่อนวันแรก"
          : !capacity
            ? "ใส่จำนวนที่นั่ง"
            : null;
  // Everything the plan depends on: a change asks the server again, after a short pause.
  const planKey = problem ? "" : JSON.stringify([programId, weekdays, timeRanges, from, to, skipDates, coachId, place, capacity]);

  useEffect(() => {
    if (!planKey) return;
    const request = ++requestRef.current;
    const timer = window.setTimeout(async () => {
      if (!formRef.current) return;
      let result: SlotPreview;
      try {
        result = await previewLessonSlots(new FormData(formRef.current));
      } catch {
        result = { error: "ตรวจรอบที่ชนกันไม่สำเร็จ ลองเปลี่ยนค่าอีกครั้ง", ok: false };
      }
      if (request === requestRef.current) setPreview({ key: planKey, result });
    }, PREVIEW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [planKey]);

  const pickProgram = (id: string) => {
    const next = programs.find((item) => item.id === id);
    const venue = venues.find((item) => item.id === next?.default_venue_id && item.status === "active");
    setProgramId(id);
    setCoachId(next?.default_coach_id ?? "");
    setPlace(venue?.id ?? "");
    if (venue) setCapacity(suggestedCapacity(venue));
  };

  const updateRow = (id: number, patch: Partial<TimeRow>) => setRows((items) => items.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const addRow = () =>
    setRows((items) => {
      const last = items[items.length - 1];
      const length = (hh69ClockMinutes(last.end) ?? 0) - (hh69ClockMinutes(last.start) ?? 0);
      return [...items, { end: hh69AddClock(last.end, length > 0 ? length : 60), id: nextRow.current++, start: last.end }];
    });

  const current = preview && preview.key === planKey && !problem ? preview.result : null;
  const checking = !problem && !current;
  const plan = current?.ok ? current : null;
  const toCreate = plan?.counts.create ?? 0;
  const items = plan ? (showAll ? plan.items : plan.items.slice(0, 24)) : [];

  return (
    <form action={generateLessonSlots} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" ref={formRef}>
      <SchemaField v2={v2} />
      {bypass ? <input name="bypass" type="hidden" value="admin" /> : null}
      <input name="timeRanges" type="hidden" value={timeRanges} />
      {weekdays.map((day) => (
        <input key={day} name="weekdays" type="hidden" value={day} />
      ))}
      {skipDates.map((date) => (
        <input key={date} name="skipDates" type="hidden" value={date} />
      ))}

      <section className={`@container grid gap-5 ${card}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-4 @lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_6rem]">
          <label className="col-span-2 block @lg:col-span-1">
            <span className={fieldLabel}>คอร์ส<Required /></span>
            <select className={fieldInput} name="programId" onChange={(event) => pickProgram(event.target.value)} required value={programId}>
              {programs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {v2 ? (
            <LessonsAdminCoachPicker
              coaches={coaches}
              defaultCoachId={program?.default_coach_id}
              defaultCoachName={program?.default_coach_id ? "" : program?.coach_name}
              key={`coach-${programId}`}
              onChange={setCoachId}
            />
          ) : (
            <label className="block">
              <span className={fieldLabel}>ผู้สอน</span>
              <input className={fieldInput} defaultValue={program?.coach_name ?? ""} key={`coach-${programId}`} name="coachName" />
            </label>
          )}
          <label className="block">
            <span className={fieldLabel}>ที่นั่ง (คน)<Required /></span>
            <input
              className={`${fieldInput} tabular-nums`}
              inputMode="numeric"
              min={1}
              name="capacity"
              onChange={(event) => setCapacity(event.target.value ? Number(event.target.value) : "")}
              required
              type="number"
              value={capacity}
            />
          </label>
        </div>

        <fieldset className="min-w-0">
          <legend className={fieldLabel}>วันที่มีเรียน<Required /></legend>
          <div className="mt-1.5 grid max-w-md grid-cols-7 gap-1.5">
            {weekdayOrder.map((day) => {
              const on = weekdays.includes(day);
              return (
                <button
                  aria-pressed={on}
                  className={`h-11 rounded-lg border text-sm font-semibold transition ${on ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-ink-muted hover:border-brand-600 hover:text-brand-600"}`}
                  key={day}
                  onClick={() => setWeekdays((list) => (on ? list.filter((item) => item !== day) : [...list, day].sort()))}
                  type="button"
                >
                  {thaiWeekdaysShort[day]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={fieldLabel}>ช่วงเวลาในแต่ละวัน<Required /></legend>
          <ul className="mt-1.5 grid gap-2">
            {rows.map((row, index) => {
              const invalid = rowProblem(row);
              return (
                <li className="min-w-0" key={row.id}>
                  <div className="flex max-w-md items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <Hh69TimePicker
                        aria-label={`ช่วงที่ ${index + 1} เวลาเริ่ม`}
                        onChange={(start) => {
                          const length = (hh69ClockMinutes(row.end) ?? 0) - (hh69ClockMinutes(row.start) ?? 0);
                          updateRow(row.id, { end: hh69AddClock(start, length > 0 ? length : 60) || row.end, start });
                        }}
                        required
                        value={row.start}
                      />
                    </div>
                    <span aria-hidden="true" className="text-ink-subtle">–</span>
                    <div className="min-w-0 flex-1">
                      <Hh69TimePicker aria-label={`ช่วงที่ ${index + 1} เวลาเลิก`} invalid={invalid} onChange={(end) => updateRow(row.id, { end })} required value={row.end} />
                    </div>
                    {rows.length > 1 ? (
                      <button
                        aria-label={`ลบช่วงที่ ${index + 1}`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-danger-bg hover:text-danger"
                        onClick={() => setRows((list) => list.filter((item) => item.id !== row.id))}
                        type="button"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  {invalid ? <p className="mt-1 text-sm font-medium text-danger">{invalid}</p> : null}
                </li>
              );
            })}
          </ul>
          <button className={`${buttonClass("ghost", "sm")} mt-1`} onClick={addRow} type="button">
            <Plus className="size-4" aria-hidden="true" />
            เพิ่มช่วงเวลา
          </button>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={fieldLabel}>ตั้งแต่วันที่ ถึงวันที่<Required /></legend>
          <div className="mt-1.5 flex max-w-md items-center gap-2">
            <div className="min-w-0 flex-1">
              <Hh69DatePicker
                aria-label="ตั้งแต่วันที่"
                name="dateFrom"
                onChange={(date) => {
                  setFrom(date);
                  if (date > to) setTo(addDays(date, 27));
                }}
                required
                short
                value={from}
              />
            </div>
            <span aria-hidden="true" className="text-ink-subtle">–</span>
            <div className="min-w-0 flex-1">
              <Hh69DatePicker aria-label="ถึงวันที่" min={from} name="dateTo" onChange={setTo} required short value={to} />
            </div>
          </div>
          <div aria-label="ระยะเวลา" className="mt-2 flex flex-wrap gap-1.5" role="group">
            {WEEKS.map((weeks) => {
              const end = addDays(from, weeks * 7 - 1);
              const on = end === to;
              return (
                <button
                  aria-pressed={on}
                  className={`h-8 rounded-full border px-3 text-xs font-semibold transition ${on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-ink-muted hover:border-brand-600 hover:text-brand-600"}`}
                  key={weeks}
                  onClick={() => setTo(end)}
                  type="button"
                >
                  {weeks} สัปดาห์
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={fieldLabel}>วันที่งดเรียน (ถ้ามี)</legend>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {skipDates.map((date) => (
              <span className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-danger/20 bg-danger-bg pl-3 text-sm font-medium tabular-nums text-danger" key={date}>
                <CalendarX2 aria-hidden="true" className="size-4 shrink-0" />
                {hh69DateChip(date)}
                <button
                  aria-label={`เอา ${hh69DateChip(date)} ออก`}
                  className="flex size-10 items-center justify-center rounded-lg transition hover:bg-white"
                  onClick={() => setSkipDates((list) => list.filter((item) => item !== date))}
                  type="button"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </span>
            ))}
            <div className="w-44">
              <Hh69DatePicker
                aria-label="เพิ่มวันงดเรียน"
                marks={Object.fromEntries(skipDates.map((date) => [date, { kind: "skip", label: "วันงดเรียน" }]))}
                max={to}
                min={from}
                onChange={(date) => date && setSkipDates((list) => (list.includes(date) ? list.filter((item) => item !== date) : [...list, date].sort()))}
                placeholder="เพิ่มวันงด"
                short
                size="sm"
                value=""
              />
            </div>
          </div>
        </fieldset>

        <MoreSettings hint="ชื่อรอบ สถานที่ คิวสำรอง สถานะ">
          <label className="block">
            <span className={fieldLabel}>ชื่อรอบที่สมาชิกเห็น</span>
            <input className={fieldInput} maxLength={120} name="title" placeholder={`เว้นว่าง = ${program?.name ?? "ชื่อคอร์ส"}`} />
          </label>
          {v2 ? (
            <LessonsAdminVenuePicker
              capacity={capacity || undefined}
              defaultVenueId={courseVenue?.id}
              key={`venue-${programId}`}
              onChange={(value) => {
                setPlace(`${value.venueId}/${value.bay}`);
                if (value.venueId) setCapacity(value.suggested);
              }}
              venues={venues}
            />
          ) : (
            <label className="block">
              <span className={fieldLabel}>สถานที่</span>
              <input className={fieldInput} name="venue" />
            </label>
          )}
          <div className="grid gap-4 @md:grid-cols-2">
            <UnitInput defaultValue={3} label="คิวสำรองต่อรอบ" name="waitlistCapacity" unit="คน" />
            <label className="block">
              <span className={fieldLabel}>สถานะ</span>
              <select className={fieldInput} defaultValue="open" name="status">
                <option value="open">เปิดจอง</option>
                <option value="draft">ฉบับร่าง (สมาชิกยังไม่เห็น)</option>
              </select>
            </label>
          </div>
          <label className="block">
            <span className={fieldLabel}>หมายเหตุ</span>
            <input className={fieldInput} name="note" />
          </label>
          <RescheduleFields cutoffHours={cutoffHours} />
          <TargetFields />
        </MoreSettings>
      </section>

      <section aria-labelledby="plan-title" className={`grid gap-3 lg:sticky lg:top-4 ${card}`}>
        <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="plan-title">
          รอบที่จะสร้าง
          {checking ? <Loader2 className="size-4 animate-spin text-ink-subtle" aria-label="กำลังตรวจรอบที่ชนกัน" /> : null}
        </h2>
        <div aria-live="polite" className="grid gap-2 text-sm">
          {problem ? (
            <p className="text-ink-muted">{problem}</p>
          ) : checking ? (
            <p className="text-ink-muted">กำลังตรวจรอบที่ชนกัน...</p>
          ) : plan ? (
            <>
              <p className="font-semibold text-ink">{plan.summary}</p>
              {plan.capacityWarning ? <p className="rounded-lg bg-warning-bg px-3 py-2 font-medium text-warning">ที่นั่งเกินสถานที่: {plan.capacityWarning}</p> : null}
            </>
          ) : current && !current.ok ? (
            <p className="rounded-lg bg-danger-bg px-3 py-2 font-medium text-danger">{current.error}</p>
          ) : null}
        </div>
        {items.length ? (
          <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line lg:max-h-[50vh]" data-testid="plan-list">
            {items.map((item) => (
              <li className={`grid gap-x-3 px-3 py-2 text-sm sm:grid-cols-[8.5rem_minmax(0,1fr)] ${item.skip ? "bg-warning-bg/50" : ""}`} key={`${item.date}-${item.start}`}>
                <span className={item.skip ? "text-ink-subtle line-through" : "font-medium text-ink"}>{formatThaiDateShort(item.date)}</span>
                <span className={`tabular-nums ${item.skip ? "text-ink-subtle" : "text-ink"}`}>
                  {item.start}–{item.end} น.
                  {item.skip ? <span className="ml-2 inline-block"><StatusBadge tone="warning">{`ข้าม · ${item.conflicts[0]?.label ?? "ชนกัน"}`}</StatusBadge></span> : null}
                  {item.skip && item.conflicts[0]?.title ? <span className="block truncate text-xs text-ink-muted">{item.conflicts[0].title} {item.conflicts[0].time ?? ""}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {plan && plan.items.length > items.length ? (
          <button className={`${buttonClass("ghost", "sm")} w-fit`} onClick={() => setShowAll(true)} type="button">
            แสดงทั้งหมด {plan.items.length} รอบ
          </button>
        ) : null}
        {toCreate ? <OpenNowOption disabled={bypass} openAt={booking.openAt} phase={booking.phase} /> : null}
        <SubmitButton className={`${buttonClass("primary")} w-full`} disabled={bypass || !toCreate} pendingText="กำลังสร้างตาราง...">
          <AddIcon className="size-4" aria-hidden="true" />
          {toCreate ? `สร้าง ${toCreate} รอบ` : "สร้างรอบเรียน"}
        </SubmitButton>
        <p className="text-xs text-ink-subtle">
          {bypass ? "โหมดทดลอง: ดูตัวอย่างได้ แต่บันทึกจริงไม่ได้" : `ครั้งละไม่เกิน ${MAX_GENERATED_SLOTS} รอบ รอบที่ชนจะถูกข้าม`}
        </p>
      </section>
    </form>
  );
}
