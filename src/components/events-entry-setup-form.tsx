"use client";

import { Link2, Plus, X } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";

import { type EventSaveState, loadTargetNames, saveEvent } from "@/app/admin/events/actions";
import { Hh69SaveBar } from "@/components/hh69/admin-save-bar";
import { Hh69AdminTermsEditor } from "@/components/hh69/admin-terms-editor";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass } from "@/components/hh69/admin-ui";
import { Hh69DatePicker } from "@/components/hh69/pickers";
import { StatusBanner } from "@/components/status-banner";
import { DateTimeField, TimeField } from "@/components/ui/date-fields";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass, fieldHint, fieldInput, fieldInputClass, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { type EntryMode, entryModeHints, entryModeLabels, entryModes, usesEntryForm } from "@/lib/entries/labels";
import type { AdminEvent } from "@/lib/events/admin-event";
import {
  DEFAULT_DIVISIONS,
  type DivisionRow,
  type EventErrors,
  type EventField,
  type TeeChoice,
  suggestEntrySlug,
  targetFields,
  teeOnCourse,
  usualTee,
} from "@/lib/events/workflow-setup";
import { hh69NormalizeSlug, hh69ToDatetimeLocal } from "@/lib/hh69/admin";
import { eventTypeLabels } from "@/lib/labels";

/** What an event has beyond loadAdminEvent(): read only by this form. */
export type EventDetails = { description: string | null; includes: string | null } & Record<(typeof targetFields)[number]["stored"], string[] | null>;

/** Who has entered already, so a change can say what it does to them. */
export type EventPeople = { byDivision: Record<string, number>; seats: number; total: number };

const start: EventSaveState = { attempt: 0, errors: {}, message: null };

function Section({ children, id, title }: { children: React.ReactNode; id: string; title: string }) {
  return (
    <section aria-labelledby={`${id}-title`} className="grid scroll-mt-20 gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0" id={id}>
      <h2 className="text-h3 font-semibold text-ink" id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">{children}</p>;
}

/** Number with its unit inside the box. */
function UnitInput({ unit, ...input }: React.InputHTMLAttributes<HTMLInputElement> & { unit: string }) {
  return (
    <span className="relative mt-1.5 block max-w-44">
      <input {...input} className={`${fieldInputClass("md", { margin: false })} max-w-none pr-14 tabular-nums`} min={0} type="number" />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">{unit}</span>
    </span>
  );
}

/**
 * Create or edit an event (/admin/events?edit=…). The questions stand in the order people think of
 * them; what is rarely changed is folded. Parts that belong to the other way of entering stay in the
 * page, switched off, so trying another choice loses nothing.
 */
export function EventsEntrySetupForm({
  canTakeMoney,
  details,
  disabled = false,
  event,
  lookup,
  origin,
  people,
  takenSlugs,
  tees,
}: {
  /** the club has an account in the payment settings */
  canTakeMoney: boolean;
  details: EventDetails | null;
  disabled?: boolean;
  /** null = a new event */
  event: AdminEvent | null;
  /** the link for looking up an association number that the club used last */
  lookup: { label: string; url: string } | null;
  origin: string;
  people: EventPeople;
  takenSlugs: string[];
  tees: TeeChoice[];
}) {
  const [state, save, saving] = useActionState(saveEvent, start);
  const { errors } = state;
  const formRef = useRef<HTMLFormElement>(null);

  const [name, setName] = useState(event?.name ?? "");
  const [type, setType] = useState(event?.eventType ?? "golf_round");
  const [date, setDate] = useState(event?.eventDate ?? "");
  const [venue, setVenue] = useState(event?.venue ?? "");
  const [mode, setMode] = useState<EntryMode>(event?.entryMode ?? "member");
  const [typedSlug, setTypedSlug] = useState(event?.entrySlug ?? null);
  const [fee, setFee] = useState(event?.memberPrice ? String(event.memberPrice) : "");
  const [capacity, setCapacity] = useState(event?.capacity ? String(event.capacity) : "");
  const [teeId, setTeeId] = useState(event?.courseTeeId ?? "");
  // An event that never had a form starts with the usual divisions.
  const [divisions, setDivisions] = useState<DivisionRow[]>(() =>
    event?.entrySlug || event?.divisions.length
      ? event.divisions.map((division) => ({ name: division, tee: event.divisionTees[division] ?? "", was: division }))
      : DEFAULT_DIVISIONS.map((division) => ({ name: division, tee: "", was: "" })),
  );

  const form = usesEntryForm(mode);
  // Suggested until the event has a form of its own: from then on an emptied link stays empty.
  const suggested = event && usesEntryForm(event.entryMode) ? null : lookup;
  const slug = typedSlug ?? suggestEntrySlug({ eventDate: date, eventType: type, name }, takenSlugs);
  const address = `${origin.replace(/^https?:\/\//, "")}/apply/`;
  const hasFee = Number(fee) > 0;
  const courseId = tees.find((tee) => tee.id === teeId)?.courseId;
  const courseTees = tees.filter((tee) => tee.courseId === courseId);
  const storedCourse = tees.find((tee) => tee.id === event?.courseTeeId)?.courseId;
  const names = divisions.map((row) => row.name.trim()).filter(Boolean);
  const gone = (event?.divisions ?? []).filter((division) => people.byDivision[division] && !divisions.some((row) => row.was === division));

  // After a refusal: unfold and focus the first field that has a message.
  useEffect(() => {
    if (!state.attempt) return;
    const wrong = formRef.current?.querySelector<HTMLElement>("[data-wrong]");
    for (let fold = wrong?.closest("details"); fold; fold = fold.parentElement?.closest("details")) fold.open = true;
    wrong?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button")?.focus({ preventScroll: true });
    wrong?.scrollIntoView({ block: "center" });
  }, [state]);
  // One element per answer: typing must not bring a dismissed message back.
  const banner = useMemo(() => (state.message ? <StatusBanner floating tone="error">{state.message}</StatusBanner> : null), [state]);

  /** Name, message and accessibility of one text field. */
  const field = (key: EventField) => ({ "aria-describedby": errors[key] ? `${key}-wrong` : undefined, "aria-invalid": errors[key] ? true : undefined, disabled, name: key });

  function chooseTee(next: string) {
    setTeeId(next);
    const course = tees.find((tee) => tee.id === next);
    if (!course) return;
    const moved = course.courseId !== courseId;
    setDivisions((rows) => rows.map((row) => ({ ...row, tee: teeOnCourse(row.tee, tees, course.courseId) || (moved ? usualTee(row.name, tees, course.courseId) : "") })));
    if (!venue.trim()) setVenue(course.courseName);
  }

  return (
    <form
      className="grid gap-6"
      onSubmit={(submit) => {
        // Not action={…}: React would then empty the fields after a refusal.
        submit.preventDefault();
        const data = new FormData(submit.currentTarget);
        startTransition(() => save(data));
      }}
      ref={formRef}
    >
      {banner}
      {event ? <input name="eventId" type="hidden" value={event.id} /> : null}

      <Section id="setup-what" title="งานอะไร เมื่อไร ที่ไหน">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_12rem]">
          <Field errors={errors} name="name">
            <label className="block">
              <span className={fieldLabel}>ชื่อกิจกรรม<Hh69Required /></span>
              <input {...field("name")} className={fieldInput} onChange={(change) => setName(change.target.value)} placeholder="เช่น คัดตัวนักกีฬากอล์ฟ ประจำปี 2570" required value={name} />
            </label>
          </Field>
          <label className="block">
            <span className={fieldLabel}>ประเภทงาน</span>
            <select className={fieldInput} disabled={disabled} name="eventType" onChange={(change) => setType(change.target.value)} value={type}>
              {Object.entries(eventTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-[13rem_10rem_minmax(0,1fr)]">
          <Field errors={errors} name="eventDate">
            <span className={fieldLabel}>วันที่<Hh69Required /></span>
            <div className="mt-1.5"><Hh69DatePicker aria-label="วันที่" disabled={disabled} name="eventDate" onChange={setDate} required short value={date} /></div>
          </Field>
          <Field errors={errors} name="teeOffTime">
            <TimeField anyMinute defaultValue={event?.teeOffTime} disabled={disabled} label="เวลาออกรอบ" name="teeOffTime" />
          </Field>
          <Field errors={errors} name="venue">
            <label className="block">
              <span className={fieldLabel}>สถานที่</span>
              <input {...field("venue")} className={fieldInput} onChange={(change) => setVenue(change.target.value)} placeholder="เว้นว่างได้ถ้ายังไม่ได้จอง" value={venue} />
            </label>
          </Field>
        </div>
      </Section>

      <Section id="setup-entry" title="การรับสมัคร">
        <fieldset disabled={disabled}>
          <legend className={fieldLabel}>ใครสมัครได้ และสมัครอย่างไร</legend>
          <div className="mt-1.5 grid gap-2 lg:grid-cols-3">
            {entryModes.map((item) => (
              <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${mode === item ? "border-brand-600 bg-brand-50" : "border-line bg-white hover:border-brand-600"}`} key={item}>
                <input checked={mode === item} className="mt-0.5 size-5 shrink-0 accent-brand-600" name="entryMode" onChange={() => setMode(item)} type="radio" value={item} />
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">{entryModeLabels[item]}</span>
                  <span className="mt-0.5 block text-sm text-ink-muted">{entryModeHints[item]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {event && people.total && usesEntryForm(event.entryMode) !== form ? (
          <Note>
            {form
              ? `คนที่กดสมัครไว้แล้ว ${people.total} คนยังอยู่ในรายชื่อ ไม่ต้องกรอกใบสมัครใหม่ แต่จะยังไม่มีประเภท กำหนดให้ได้ในหน้าภาพรวม`
              : `ใบสมัคร ${people.total} ใบยังอยู่ครบ แต่ลิงก์รับสมัครจะใช้ไม่ได้ สมาชิกที่จะสมัครเพิ่มกดสมัครในแอปแทน`}
          </Note>
        ) : null}

        <fieldset className={form ? "grid gap-4" : "hidden"} disabled={disabled || !form}>
          <legend className="sr-only">ลิงก์รับสมัคร</legend>
          <Field errors={errors} name="entrySlug">
            <label className="block">
              <span className={fieldLabel}>ชื่อลิงก์<Hh69Required /></span>
              <span className="mt-1.5 flex min-w-0 overflow-hidden rounded-lg border border-line bg-white transition focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-600/10">
                <span className="hidden shrink-0 items-center border-r border-line bg-canvas px-3 text-sm text-ink-subtle sm:flex">{address}</span>
                <input
                  {...field("entrySlug")}
                  autoCapitalize="none"
                  autoComplete="off"
                  className="h-11 min-w-0 flex-1 px-3 text-ink outline-none"
                  onBlur={() => typedSlug !== null && setTypedSlug(hh69NormalizeSlug(typedSlug))}
                  onChange={(change) => setTypedSlug(change.target.value)}
                  spellCheck={false}
                  value={slug}
                />
              </span>
            </label>
            <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-sm font-medium text-brand-700">
              <Link2 aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0 break-all" data-entry-address>{address}{hh69NormalizeSlug(slug)}</span>
            </p>
            {event?.entrySlug && hh69NormalizeSlug(slug) !== event.entrySlug ? (
              <Note>ลิงก์เดิมที่ลงท้ายด้วย {event.entrySlug} จะใช้ไม่ได้ทันที ต้องส่งลิงก์ใหม่ให้ผู้สมัคร</Note>
            ) : null}
          </Field>
          <Field errors={errors} name="entryCloseAt">
            <DateTimeField defaultTime="18:00" defaultValue={hh69ToDatetimeLocal(event?.entryCloseAt)} hint="เวลาไทย เว้นว่าง = ปิดเองเมื่อครบ" label="ปิดรับสมัคร" name="entryCloseAt" />
          </Field>
          <Field errors={errors} name="entryTerms">
            <Hh69AdminTermsEditor
              defaultValue={event?.entryTerms ?? ""}
              label="ประกาศที่ผู้สมัครต้องกดรับทราบ"
              name="entryTerms"
              noun="ประกาศ"
              placeholder={"# ประกาศการแข่งขัน\n1. มาถึงสนามก่อนเวลาออกรอบ 45 นาที\n2. ถ้าไม่มาในวันแข่ง ไม่คืนค่าสมัคร"}
              version={event?.entryTerms ? event.entryTermsVersion : null}
            />
          </Field>
          <label className={hh69CheckRow}>
            <input className={hh69CheckboxClass} defaultChecked={event?.entryTermsScroll ?? true} name="entryTermsScroll" type="checkbox" />
            <span>ต้องเลื่อนอ่านประกาศจนจบก่อนกดรับทราบ</span>
          </label>

          <MoreSettings hint={`ประเภท ${names.join(", ") || "ไม่แบ่ง"} · เวลาเปิด · การตรวจสิทธิ์ · ลิงก์หาเลขสมาชิก`}>
            <Field errors={errors} name="entryOpenAt">
              <DateTimeField defaultValue={hh69ToDatetimeLocal(event?.entryOpenAt)} hint="เว้นว่าง = รับทันทีที่กดเปิดรับสมัคร" label="เริ่มรับสมัคร" name="entryOpenAt" />
            </Field>

            <Field errors={errors} name="divisions">
              <fieldset>
                <legend className={fieldLabel}>ประเภทการแข่งขัน</legend>
                <input name="divisions" type="hidden" value={JSON.stringify(divisions)} />
                <ul className="mt-1.5 grid gap-2">
                  {divisions.map((row, index) => {
                    const count = people.byDivision[row.was] ?? 0;
                    return (
                      <li className="flex flex-wrap items-center gap-2" key={index}>
                        <input
                          aria-label={`ประเภทที่ ${index + 1}`}
                          className={`${fieldInputClass("md", { margin: false })} max-w-64`}
                          maxLength={60}
                          onChange={(change) => setDivisions(divisions.map((item, at) => (at === index ? { ...item, name: change.target.value } : item)))}
                          value={row.name}
                        />
                        <button aria-label={`เอาประเภท ${row.name || index + 1} ออก`} className={buttonClass("ghost", "sm")} onClick={() => setDivisions(divisions.filter((_, at) => at !== index))} type="button">
                          <X aria-hidden="true" className="size-4" />
                        </button>
                        {count ? (
                          <span className="text-sm text-ink-muted">
                            {row.name.trim() !== row.was ? `ผู้สมัคร ${count} คนย้ายมาชื่อใหม่ด้วย` : `สมัครแล้ว ${count} คน`}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {gone.map((division) => (
                  <p className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning" key={division}>
                    เอา “{division}” ออก: {people.byDivision[division]} คนยังอยู่ในรายชื่อ แต่ตารางคะแนนจะแสดงเป็น “ไม่ระบุประเภท”
                    <button className="font-semibold underline" onClick={() => setDivisions([...divisions, { name: division, tee: event?.divisionTees[division] ?? "", was: division }])} type="button">เอากลับมา</button>
                  </p>
                ))}
                <button className={`${buttonClass("secondary", "sm")} mt-2`} onClick={() => setDivisions([...divisions, { name: "", tee: "", was: "" }])} type="button">
                  <Plus aria-hidden="true" className="size-4" />
                  เพิ่มประเภท
                </button>
                <span className={fieldHint}>จัดอันดับแยกตามประเภท ลบให้หมดถ้าแข่งรวมกัน</span>
              </fieldset>
            </Field>

            <label className={hh69CheckRow}>
              <input className={hh69CheckboxClass} defaultChecked={event?.entrySlug ? event.requireAssociation : true} name="requireAssociation" type="checkbox" />
              <span>
                ตรวจว่าเป็นสมาชิกสมาคมสโมสรก่อนยืนยันสิทธิ์
                <span className="block text-xs font-normal text-ink-subtle">ผู้สมัครต้องกรอกเลขสมาชิกสมาคม และเจ้าหน้าที่อนุมัติทีละใบหรือทั้งชุด ปิดไว้ = ทุกคนที่กรอกได้สิทธิ์ทันที</span>
              </span>
            </label>
            {mode === "form_public" ? (
              <label className={hh69CheckRow}>
                <input className={hh69CheckboxClass} defaultChecked={event?.requireClubMember} name="requireClubMember" type="checkbox" />
                <span>
                  ขอให้สมัครสมาชิกชมรมก่อนวันแข่ง
                  <span className="block text-xs font-normal text-ink-subtle">เตือนผู้สมัคร และมีรายชื่อให้โทรตาม ไม่กันคนที่ยังไม่ได้สมัครสมาชิก</span>
                </span>
              </label>
            ) : event?.requireClubMember ? <input name="requireClubMember" type="hidden" value="on" /> : null}

            <div className="grid gap-4 md:grid-cols-2">
              <Field errors={errors} name="lookupUrl">
                <label className="block">
                  <span className={fieldLabel}>ลิงก์ค้นหาเลขสมาชิกสมาคมสโมสร</span>
                  <input {...field("lookupUrl")} className={fieldInput} defaultValue={event?.associationLookupUrl ?? suggested?.url ?? ""} inputMode="url" maxLength={1000} placeholder="https://…" />
                </label>
                <span className={fieldHint}>แสดงข้างช่องเลขสมาชิกในใบสมัคร เว้นว่าง = ไม่แสดง</span>
              </Field>
              <Field errors={errors} name="lookupLabel">
                <label className="block">
                  <span className={fieldLabel}>ข้อความบนลิงก์</span>
                  <input {...field("lookupLabel")} className={fieldInput} defaultValue={event?.associationLookupLabel ?? suggested?.label ?? ""} maxLength={80} />
                </label>
              </Field>
            </div>
          </MoreSettings>
        </fieldset>

        <fieldset className={form ? "hidden" : "grid gap-4"} disabled={disabled || form}>
          <legend className="sr-only">ผู้มีสิทธิ์สมัคร</legend>
          <TargetFields details={details} disabled={disabled} />
        </fieldset>
      </Section>

      <Section id="setup-fee" title="ค่าสมัครและจำนวนรับ">
        <div className="flex flex-wrap gap-4">
          <Field errors={errors} name="memberPrice">
            <label className="block">
              <span className={fieldLabel}>{form ? "ค่าสมัคร (ทุกคนเท่ากัน)" : "ค่าสมัครสำหรับสมาชิก"}</span>
              <UnitInput {...field("memberPrice")} inputMode="decimal" onChange={(change) => setFee(change.target.value)} placeholder="0 = ฟรี" step="0.01" unit="บาท" value={fee} />
            </label>
          </Field>
          {form ? null : (
            <Field errors={errors} name="guestPrice">
              <label className="block">
                <span className={fieldLabel}>ค่าสมัครสำหรับแขก</span>
                <UnitInput {...field("guestPrice")} defaultValue={event?.guestPrice || ""} inputMode="decimal" placeholder="0 = ฟรี" step="0.01" unit="บาท" />
              </label>
            </Field>
          )}
          <Field errors={errors} name="capacity">
            <label className="block">
              <span className={fieldLabel}>จำนวนรับ</span>
              <UnitInput {...field("capacity")} inputMode="numeric" onChange={(change) => setCapacity(change.target.value)} placeholder="ไม่จำกัด" unit="คน" value={capacity} />
            </label>
          </Field>
        </div>
        {hasFee && !canTakeMoney ? (
          <Note>
            ชมรมยังไม่ได้ตั้งบัญชีรับเงิน ผู้สมัครจะไม่รู้ว่าต้องโอนไปที่ไหน{form ? " จึงยังเปิดรับสมัครไม่ได้" : ""}{" "}
            <Link className="font-semibold underline" href="/admin/payments/settings">ตั้งบัญชีรับเงิน</Link>
          </Note>
        ) : null}
        {Number(capacity) > 0 && Number(capacity) < people.seats ? <Note>มีคนได้ที่นั่งแล้ว {people.seats} คน ทุกคนยังอยู่ แต่คนที่สมัครเพิ่มจะเข้าคิวสำรอง</Note> : null}
        <MoreSettings hint={form && hasFee ? "สิ่งที่รวมในค่าสมัคร · แนบสลิปตอนสมัคร" : "สิ่งที่รวมในค่าสมัคร"}>
          <Field errors={errors} name="includes">
            <label className="block">
              <span className={fieldLabel}>สิ่งที่รวมในค่าสมัคร</span>
              <input {...field("includes")} className={fieldInput} defaultValue={details?.includes ?? ""} placeholder="เช่น ค่ากรีน แคดดี้ อาหารเย็น" />
            </label>
          </Field>
          {/* Hidden without a fee, but still posted: the choice is there again when a fee is typed. */}
          <label className={form && hasFee ? hh69CheckRow : "hidden"}>
            <input className={hh69CheckboxClass} defaultChecked={event?.slipWithEntry ?? true} disabled={disabled || !form} name="slipWithEntry" type="checkbox" />
            <span>
              แนบสลิปตั้งแต่ตอนสมัคร
              <span className="block text-xs font-normal text-ink-subtle">ปิดไว้ = ผู้สมัครชำระเงินหลังเจ้าหน้าที่ตรวจสิทธิ์ผ่านแล้ว</span>
            </span>
          </label>
        </MoreSettings>
      </Section>

      <Section id="setup-course" title="สนามและที">
        <label className="block max-w-xl">
          <span className={fieldLabel}>สนามและทีที่ใช้คิดสกอร์</span>
          <select className={fieldInput} disabled={disabled} name="courseTeeId" onChange={(change) => chooseTee(change.target.value)} value={teeId}>
            <option value="">ยังไม่เลือก</option>
            {[...new Map(tees.map((tee) => [tee.courseId, tee.courseName]))].map(([id, course]) => (
              <optgroup key={id} label={course}>
                {tees.filter((tee) => tee.courseId === id).map((tee) => <option key={tee.id} value={tee.id}>{course} · {tee.label}</option>)}
              </optgroup>
            ))}
          </select>
          <span className={fieldHint}>
            ใช้พาร์และลำดับความยาก (SI) ของสนามนี้ ·{" "}
            <Link className="font-medium text-brand-600 hover:underline" href="/admin/events/courses">จัดการสนามและที</Link>
          </span>
        </label>
        {people.total && storedCourse && courseId !== storedCourse ? <Note>เปลี่ยนสนามแล้ว ทีที่ตั้งรายคนไว้จะกลับมาใช้ทีของประเภทหรือทีหลัก</Note> : null}
        {form && courseTees.length > 1 && names.length ? (
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <legend className={fieldLabel}>ทีของแต่ละประเภท</legend>
            {divisions.map((row, index) =>
              row.name.trim() ? (
                <label className="block" key={index}>
                  <span className="text-sm text-ink">{row.name}</span>
                  <select
                    className={fieldInputClass("md")}
                    disabled={disabled}
                    onChange={(change) => setDivisions(divisions.map((item, at) => (at === index ? { ...item, tee: change.target.value } : item)))}
                    value={row.tee === teeId ? "" : row.tee}
                  >
                    <option value="">ทีหลัก ({courseTees.find((tee) => tee.id === teeId)?.name})</option>
                    {courseTees.filter((tee) => tee.id !== teeId).map((tee) => <option key={tee.id} value={tee.id}>{tee.name}</option>)}
                  </select>
                </label>
              ) : null,
            )}
          </fieldset>
        ) : null}
      </Section>

      <Section id="setup-details" title="รายละเอียด">
        <Field errors={errors} name="description">
          <label className="block">
            <span className={fieldLabel}>ข้อความในหน้ากิจกรรม</span>
            <textarea {...field("description")} className={fieldTextarea} defaultValue={details?.description ?? ""} placeholder="กำหนดการ การแต่งกาย จุดนัดพบ ฯลฯ" rows={4} />
          </label>
        </Field>
      </Section>

      <Hh69SaveBar
        disabled={disabled}
        hint={event ? "แก้แล้วกดบันทึก" : "สร้างแล้วเป็นฉบับร่าง ยังไม่มีใครเห็นจนกว่าจะเปิดรับสมัคร"}
        label={event ? "บันทึก" : "สร้างกิจกรรม"}
        pending={saving}
      />
    </form>
  );
}

/** A field with its message under it; after a refusal the page goes to the first `data-wrong`. */
function Field({ children, errors, name }: { children: React.ReactNode; errors: EventErrors; name: EventField }) {
  return (
    <div className="min-w-0" data-wrong={errors[name] ? "" : undefined}>
      {children}
      {errors[name] ? <p className="mt-1 text-sm font-medium text-danger" id={`${name}-wrong`}>{errors[name]}</p> : null}
    </div>
  );
}

/** Who may press "สมัคร" on a one-press event. The names are suggested from the association directory. */
function TargetFields({ details, disabled }: { details: EventDetails | null; disabled: boolean }) {
  const [names, setNames] = useState<Record<string, string[]> | null>(null);
  const asked = useRef(false);
  const limited = targetFields.some((target) => details?.[target.stored]?.length);

  return (
    <MoreSettings hint={limited ? "จำกัดเฉพาะบางหน่วยงาน" : "สมาชิกทุกคน"} title="ผู้มีสิทธิ์สมัคร">
      <p className="text-sm text-ink-muted">เว้นว่างทุกช่อง = สมาชิกทุกคนสมัครได้ · ใส่หลายค่าคั่นด้วยจุลภาค (,) · ชื่อต้องตรงกับฐานสมาชิกสมาคม ไม่อย่างนั้นจะไม่มีใครสมัครได้</p>
      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
        onFocus={() => {
          if (asked.current) return;
          asked.current = true;
          // Suggestions only: without them the boxes still take text.
          loadTargetNames().then(setNames, () => (asked.current = false));
        }}
      >
        {targetFields.map((target) => (
          <label className="block" key={target.key}>
            <span className={fieldLabel}>{target.label}</span>
            <input autoComplete="off" className={fieldInput} defaultValue={details?.[target.stored]?.join(", ") ?? ""} disabled={disabled} list={`names-${target.column}`} name={target.key} placeholder="ทุกคน" />
            <datalist id={`names-${target.column}`}>{names?.[target.column]?.map((value) => <option key={value} value={value} />)}</datalist>
          </label>
        ))}
      </div>
    </MoreSettings>
  );
}
