import Link from "next/link";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CircleOff } from "lucide-react";

import { closeLessonDay } from "@/app/admin/lessons/calendar-actions";
import { LessonsAdminDialog } from "@/components/lessons-admin-dialog";
import { Required, lessonSlotStatusLabels } from "@/components/lessons-admin-fields";
import { formatTimeRange } from "@/components/lesson-slot-table";
import { FilterSelect } from "@/components/ui/filter-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonSecondary, fieldInput, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { UNSET, formatThaiDateLong, formatThaiDateShort, orUnset } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { type ProjectSession, groupNumber, isFullClass, learnerText, projectNote, shortCoach, waitingNote, withProjects } from "@/lib/lessons/project-sessions";
import {
  type AdminLessonProgram,
  type AdminLessonSlot,
  type CalendarQuery,
  type CalendarView,
  calendarStep,
  dayCloseSummary,
  lessonsAdminHref,
} from "@/lib/lessons/admin";
import { type CalendarDay, type FillLevel, type SlotFill, buildMonth, buildWeek, slotFill, thaiMonthsShort } from "@/lib/lessons/calendar";
import { type PlacedSlot, gridHours, gridScale, placeDay } from "@/lib/lessons/week-grid";
import { type CoachFlag, coachRequestKindLabels } from "@/lib/lessons/coach-requests";
import type { LessonClosure, LessonCoach, LessonVenue } from "@/lib/lessons/types";
import type { StatusTone } from "@/lib/status";

// ปฏิทินรอบเรียน (admin): week (default) / month / list, Bangkok dates, filters by course, coach
// and venue. A round links to ?slot=<id>, which opens the side panel (see lessons-admin-slot-panel).

const levelCard: Record<FillLevel, string> = {
  closed: "border-line bg-neutral-bg",
  empty: "border-line bg-white",
  full: "border-warning/40 bg-warning-bg",
  high: "border-warning/30 bg-warning-bg",
  low: "border-info/20 bg-white",
  medium: "border-info/30 bg-info-bg",
};

const toneBar: Record<StatusTone, string> = {
  danger: "bg-danger",
  info: "bg-info",
  neutral: "bg-neutral/50",
  success: "bg-success",
  warning: "bg-warning",
};

const toneText: Record<StatusTone, string> = {
  danger: "text-danger",
  info: "text-info",
  neutral: "text-ink-subtle",
  success: "text-success",
  warning: "text-warning",
};

function fillWord(fill: SlotFill) {
  if (fill.level === "closed") return "ปิด";
  if (fill.level === "full") return "เต็ม";
  if (fill.level === "high") return "ใกล้เต็ม";
  return `${fill.percent}%`;
}

function FillBar({ fill }: { fill: SlotFill }) {
  return (
    <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-line">
      <span className={`block h-full rounded-full ${toneBar[fill.tone]}`} style={{ width: `${fill.level === "closed" ? 100 : Math.max(fill.percent, fill.taken ? 6 : 0)}%` }} />
    </span>
  );
}

export type CalendarProps = {
  /** every round of the range before the course / coach / venue filter (closing a day closes them all) */
  allSlots?: AdminLessonSlot[];
  bypass: boolean;
  closures: LessonClosure[];
  /** rounds with a pending coach leave / swap request or without a coach after a leave */
  coachFlags?: Record<string, CoachFlag>;
  coaches: LessonCoach[];
  /** another page showing this calendar (the instructor's): its own addresses, without the list view */
  links?: { class: (id: string) => string; to: (patch: Partial<CalendarQuery>) => string };
  programs: AdminLessonProgram[];
  /** classes of the sign-up projects in the same weeks; each opens its own panel */
  projectSessions?: ProjectSession[];
  query: CalendarQuery;
  /** the project class whose panel is open */
  selectedClass?: string;
  slots: AdminLessonSlot[];
  today: string;
  v2: boolean;
  venues: LessonVenue[];
};

function href(props: Pick<CalendarProps, "bypass" | "links" | "query">, patch: Partial<CalendarQuery>) {
  if (props.links) return props.links.to(patch);
  return lessonsAdminHref({ ...props.query, slot: "", ...patch, bypass: props.bypass });
}

/** ?class=<id>: the panel of a project class, on the same calendar. */
function classHref(props: Pick<CalendarProps, "bypass" | "links" | "query">, id: string) {
  if (props.links) return props.links.class(id);
  return lessonsAdminHref({ ...props.query, bypass: props.bypass, extra: { class: id }, slot: "" });
}

const learnersText = (session: ProjectSession) => session.learners.map(learnerText).join(", ") || (session.taken ? `${session.taken} คน` : "ยังไม่มีผู้เรียน");

/** Coach line of a round: "ต้องหาผู้สอนแทน" (danger) after an approved leave, or the coach + a pending request. */
function CoachLine({ flag, name }: { flag: CoachFlag | undefined; name: string | null | undefined }) {
  if (flag?.state === "needs_coach") {
    return (
      <span className="flex items-center gap-1 truncate text-xs font-semibold text-danger">
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        ต้องหาผู้สอนแทน
      </span>
    );
  }
  return (
    <>
      <span className="block truncate text-xs text-ink-muted">{orUnset(name, "ไม่ระบุผู้สอน")}</span>
      {flag?.state === "pending" ? (
        <span className="flex items-center gap-1 truncate text-xs font-semibold text-warning">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          {coachRequestKindLabels[flag.kind]} · รออนุมัติ
        </span>
      ) : null}
    </>
  );
}

function coachFlagText(flag: CoachFlag | undefined) {
  if (!flag) return "";
  return flag.state === "needs_coach" ? " ต้องหาผู้สอนแทน" : ` ผู้สอน${coachRequestKindLabels[flag.kind]} รออนุมัติ`;
}

function SlotCard({ props, slot }: { props: CalendarProps; slot: AdminLessonSlot & { fill: SlotFill } }) {
  const fill = slot.fill;
  const selected = props.query.slot === slot.id;
  const cancelled = slot.status === "cancelled";
  const flag = cancelled ? undefined : props.coachFlags?.[slot.id];
  return (
    <Link
      aria-current={selected ? "true" : undefined}
      aria-label={`${slot.title} ${formatTimeRange(slot.start_time, slot.end_time)} ${fill.label}${cancelled ? " ยกเลิกแล้ว" : ""}${coachFlagText(flag)}`}
      className={`block rounded-lg border px-3 py-2 text-left transition hover:border-brand-600 hover:shadow-card focus-visible:outline-2 focus-visible:outline-brand-600 ${levelCard[fill.level]} ${selected ? "ring-2 ring-brand-600" : ""}`}
      href={href(props, { slot: slot.id })}
      scroll={false}
    >
      <span className="flex items-center justify-between gap-2">
        <span className={`text-sm font-semibold tabular-nums ${cancelled ? "text-ink-subtle line-through" : "text-ink"}`}>{formatTimeRange(slot.start_time, slot.end_time)}</span>
        <span className={`text-xs font-medium tabular-nums ${toneText[fill.tone]}`}>{fillWord(fill)}</span>
      </span>
      <span className={`mt-0.5 block truncate text-sm font-medium ${cancelled ? "text-ink-subtle" : "text-ink"}`}>{slot.title}</span>
      {slot.program_name && slot.program_name !== slot.title ? <span className="block truncate text-xs text-ink-muted">{slot.program_name}</span> : null}
      <CoachLine flag={flag} name={slot.coach_name} />
      <span className="block truncate text-xs text-ink-muted">{orUnset(slot.venue, "ไม่ระบุสถานที่")}</span>
      <FillBar fill={fill} />
      <span className="mt-1 block text-xs tabular-nums text-ink-muted">{cancelled ? "ยกเลิกแล้ว" : slot.status === "draft" ? "ฉบับร่าง" : fill.label}</span>
    </Link>
  );
}

function CloseDayButton({ day, props, returnTo }: { day: CalendarDay<AdminLessonSlot>; props: CalendarProps; returnTo: string }) {
  const daySlots = (props.allSlots ?? props.slots).filter((slot) => slot.lesson_date === day.date);
  const summary = dayCloseSummary(daySlots);
  const classes = openProjectClasses(props, day.date);
  const classLearners = classes.reduce((sum, session) => sum + session.taken, 0);
  const CloseIcon = CircleOff;
  return (
    <LessonsAdminDialog
      title={`งดเรียน ${formatThaiDateLong(day.date)}`}
      trigger={
        <>
          <CloseIcon className="size-3.5" aria-hidden="true" />
          งดเรียนทั้งวัน
        </>
      }
      triggerClassName="inline-flex h-11 items-center sm:h-8 gap-1 rounded-md px-2 text-xs font-semibold text-danger transition hover:bg-danger-bg"
      triggerLabel={`งดเรียนทั้งวัน ${formatThaiDateShort(day.date)}`}
    >
      <form action={closeLessonDay} className="grid gap-4">
        <input name="date" type="hidden" value={day.date} />
        <input name="returnTo" type="hidden" value={returnTo} />
        <p className="text-ink-muted">
          วันนั้นมี <span className="font-semibold tabular-nums text-ink">{summary.slots}</span> รอบ ผู้จองและคิวสำรอง{" "}
          <span className="font-semibold tabular-nums text-ink">{summary.people}</span> คน ทุกรอบจะถูกยกเลิก คืนเครดิต และแจ้งเตือนผู้จองทุกคนในแอป
        </p>
        {classes.length ? (
          <p className="text-ink-muted">
            คาบโครงการ <span className="font-semibold tabular-nums text-ink">{classes.length}</span> คาบ ผู้เรียน{" "}
            <span className="font-semibold tabular-nums text-ink">{classLearners}</span> คน ที่ยังไม่เริ่มจะถูกยกเลิกด้วย ผู้เรียนได้สิทธิ์เรียนคืน และผู้เรียนกับผู้สอนได้รับแจ้งเตือน
            {props.venues.length ? " (ถ้าเลือกเฉพาะสถานที่ จะยกเลิกเฉพาะคาบที่สถานที่เขียนตรงกับชื่อนั้น)" : ""}
          </p>
        ) : null}
        {props.venues.length ? (
          <label className="block">
            <span className={fieldLabel}>งดเรียนที่</span>
            <select className={fieldInput} defaultValue="" name="venueId">
              <option value="">ทุกสถานที่ (ทั้งชมรม)</option>
              {props.venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  เฉพาะ {venue.name} ({dayCloseSummary(daySlots, venue.id).slots} รอบ)
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block">
          <span className={fieldLabel}>เหตุผล<Required /></span>
          <textarea className={fieldTextarea} name="reason" placeholder="เช่น ฝนตกหนัก สนามปิด" required rows={2} />
          <span className="mt-1 block text-xs text-ink-subtle">สมาชิกเห็นข้อความนี้ในการแจ้งเตือน</span>
        </label>
        {props.bypass ? <p className="text-sm text-warning">โหมดทดลอง: บันทึกจริงไม่ได้</p> : null}
        <button className={buttonClass("danger")} disabled={props.bypass} type="submit">
          <CloseIcon className="size-4" aria-hidden="true" />
          ยืนยันงดเรียน
        </button>
      </form>
    </LessonsAdminDialog>
  );
}

/** Project classes of the day that a closure would cancel. The database leaves out any that has already started. */
function openProjectClasses(props: CalendarProps, date: string) {
  return (props.projectSessions ?? []).filter((session) => session.date === date && !session.cancelled);
}

type Scale = ReturnType<typeof gridScale>;

/** Where a round sits in its day column. */
function placeStyle({ lane, lanes, minutes, top }: Pick<PlacedSlot<unknown>, "lane" | "lanes" | "minutes" | "top">, scale: Scale) {
  const start = scale.at(top);
  return {
    height: `${scale.at(top + minutes) - start - 0.125}rem`,
    left: `calc(${(lane * 100) / lanes}% + 2px)`,
    top: `${start + 0.0625}rem`,
    width: `calc(${100 / lanes}% - 4px)`,
  };
}

/**
 * Project classes are dashed ("from a project"): light green once everyone it has room for is in, brand
 * colour until then. Held and everyone ticked: solid green with white text.
 */
function projectLook(session: ProjectSession) {
  if (session.checked) return { card: "border-solid border-success bg-success", empty: "text-white", muted: "text-white", name: "text-white", text: "text-white" };
  const plain = { empty: "text-ink-subtle", muted: "text-ink-muted", name: "text-ink" };
  if (session.cancelled) return { ...plain, card: "border-dashed border-line bg-neutral-bg", text: "text-ink-subtle" };
  return isFullClass(session)
    ? { ...plain, card: "border-dashed border-success/60 bg-success-bg", text: "text-success" }
    : { ...plain, card: "border-dashed border-brand-600/60 bg-brand-50", text: "text-brand-600" };
}

/** In front of the time of a class whose learners are all ticked. */
function CheckedMark({ session }: { session: ProjectSession }) {
  return session.checked ? <Check aria-hidden="true" className="mr-0.5 inline size-3.5 align-[-2px]" strokeWidth={3} /> : null;
}

/** A round in the time grid: as tall as it lasts, beside the rounds it overlaps. */
function GridSlot({ placed, props, scale }: { placed: PlacedSlot<AdminLessonSlot & { fill: SlotFill }>; props: CalendarProps; scale: Scale }) {
  const { slot } = placed;
  const fill = slot.fill;
  const cancelled = slot.status === "cancelled";
  const flag = cancelled ? undefined : props.coachFlags?.[slot.id];
  return (
    <Link
      aria-current={props.query.slot === slot.id ? "true" : undefined}
      aria-label={`${slot.title} ${formatTimeRange(slot.start_time, slot.end_time)} ${fill.label}${cancelled ? " ยกเลิกแล้ว" : ""}${coachFlagText(flag)}`}
      className={`absolute z-10 overflow-hidden rounded-md border px-1.5 py-1 text-xs leading-4 transition hover:z-20 hover:border-brand-600 hover:shadow-card focus-visible:outline-2 focus-visible:outline-brand-600 ${levelCard[fill.level]} ${props.query.slot === slot.id ? "ring-2 ring-brand-600" : ""}`}
      href={href(props, { slot: slot.id })}
      scroll={false}
      style={placeStyle(placed, scale)}
      title={`${formatTimeRange(slot.start_time, slot.end_time)} ${slot.title} · ${fill.label} · ${orUnset(slot.coach_name, "ไม่ระบุผู้สอน")}`}
    >
      <span className={`block truncate font-semibold tabular-nums ${cancelled ? "text-ink-subtle line-through" : "text-ink"}`}>
        {slot.start_time.slice(0, 5)} <span className={toneText[fill.tone]}>{cancelled ? "" : `${fill.taken}/${fill.capacity}`}</span>
      </span>
      <span className={`block truncate font-medium ${cancelled ? "text-ink-subtle" : "text-ink"}`}>{slot.title}</span>
      {flag?.state === "needs_coach" ? (
        <span className="block truncate font-semibold text-danger">ต้องหาผู้สอนแทน</span>
      ) : (
        <span className={`block truncate ${flag ? "font-semibold text-warning" : "text-ink-muted"}`}>{flag ? coachRequestKindLabels[flag.kind] : orUnset(slot.coach_name, "ไม่ระบุผู้สอน")}</span>
      )}
    </Link>
  );
}

/** The name gives way in a narrow cell, the number stays. */
function LearnerLine({ learner }: { learner: ProjectSession["learners"][number] }) {
  return (
    <span className="flex min-w-0 gap-1 font-medium">
      <span className="truncate">{learner.name}</span>
      {learner.number ? <span className="shrink-0 tabular-nums">{learner.number}</span> : null}
      {learner.absent ? <span className="shrink-0 underline underline-offset-2">ขาด</span> : null}
    </span>
  );
}

/** Who teaches a project class, or what is wrong with that: on leave without a stand-in, or a request waiting. */
function ProjectCoach({ flag, look, session }: { flag: CoachFlag | undefined; look: ReturnType<typeof projectLook>; session: ProjectSession }) {
  if (session.cancelled || !flag) return <span className={look.muted}>{orUnset(shortCoach(session.coach), "ไม่ระบุผู้สอน")}</span>;
  return flag.state === "needs_coach" ? <span className="font-semibold text-danger">ต้องหาผู้สอนแทน</span> : <span className="font-semibold text-warning">{coachRequestKindLabels[flag.kind]} · รออนุมัติ</span>;
}

/** A project class in the time grid: when, then one line per learner with the class they are at. */
function GridProject({ placed, props, scale }: { placed: PlacedSlot<ProjectSession>; props: CalendarProps; scale: Scale }) {
  const { slot } = placed;
  const look = projectLook(slot);
  const flag = props.coachFlags?.[slot.id];
  return (
    <Link
      aria-current={props.selectedClass === slot.id ? "true" : undefined}
      aria-label={`${projectLabel(slot)}${coachFlagText(flag)}`}
      className={`absolute z-10 overflow-hidden rounded-md border ${look.card} px-1.5 py-1 text-xs leading-4 transition hover:z-20 hover:border-solid hover:shadow-card focus-visible:outline-2 focus-visible:outline-brand-600 ${props.selectedClass === slot.id ? "ring-2 ring-brand-600" : ""}`}
      href={classHref(props, slot.id)}
      scroll={false}
      style={placeStyle(placed, scale)}
      title={projectLabel(slot)}
    >
      <span className={`block truncate font-semibold tabular-nums ${slot.cancelled ? "text-ink-subtle line-through" : look.name}`}>
        <CheckedMark session={slot} />
        {slot.start_time} <span className={look.text}>{projectNote(slot)}</span>
      </span>
      {slot.learners.length ? (
        <span className={`block ${look.name}`}>
          {slot.learners.map((learner, index) => (
            <LearnerLine key={`${learner.name}-${index}`} learner={learner} />
          ))}
        </span>
      ) : (
        <span className={`block truncate ${look.empty}`}>{learnersText(slot)}</span>
      )}
      <span className="block truncate">
        <ProjectCoach flag={flag} look={look} session={slot} />
      </span>
    </Link>
  );
}

/** The same class in the day list of phones and tablets. */
function ProjectCard({ props, session }: { props: CalendarProps; session: ProjectSession }) {
  const look = projectLook(session);
  return (
    <Link className={`block rounded-lg border ${look.card} px-3 py-2 transition hover:border-solid hover:shadow-card`} href={classHref(props, session.id)} scroll={false}>
      <span className="flex items-center justify-between gap-2">
        <span className={`text-sm font-semibold tabular-nums ${session.cancelled ? "text-ink-subtle line-through" : look.name}`}><CheckedMark session={session} />{formatTimeRange(session.start_time, session.end_time)}</span>
        <span className={`text-xs font-medium tabular-nums ${look.text}`}>{session.cancelled ? "ยกเลิกแล้ว" : session.checked ? "เช็กชื่อแล้ว" : projectNote(session)}</span>
      </span>
      <span className={`mt-0.5 block text-sm ${session.learners.length ? `font-medium ${look.name}` : look.empty}`}>{learnersText(session)}</span>
      <span className={`block text-xs ${look.muted}`}>
        <ProjectCoach flag={props.coachFlags?.[session.id]} look={look} session={session} /> · {session.title}
      </span>
    </Link>
  );
}

function projectLabel(session: ProjectSession) {
  return `${session.kindLabel}${groupNumber(session) ? ` ครั้งที่ ${session.number}` : ""} ${session.title} ${formatTimeRange(session.start_time, session.end_time)} ${session.cancelled ? "ยกเลิกแล้ว" : `${session.taken}/${session.capacity} คน${session.waiting ? ` รอคิว ${session.waiting} คน` : ""}${session.checked ? " เช็กชื่อแล้ว" : ""}`} ${session.learners.map(learnerText).join(", ")} ผู้สอน ${orUnset(session.coach, "ไม่ระบุ")}`;
}

/**
 * Week: from lg up a time grid (days across, hours down) where an empty cell adds a round at that
 * time and a round opens its panel; on phones and tablets a list per day with "+ เพิ่มรอบ".
 */
type DayEntry = ReturnType<typeof dayEntries>[number];

/** What each day shows, shared by the week grid and the phone day list. */
function dayEntries(props: CalendarProps, calendarDays: CalendarDay<AdminLessonSlot>[]) {
  const projects = props.projectSessions ?? [];
  const closuresByDate = new Map<string, LessonClosure[]>();
  props.closures.forEach((closure) => closuresByDate.set(closure.closure_date, [...(closuresByDate.get(closure.closure_date) ?? []), closure]));
  return calendarDays.map((day) => ({
    canAdd: !day.isPast && props.programs.length > 0,
    canClose: props.v2 && !day.isPast && (dayCloseSummary((props.allSlots ?? props.slots).filter((slot) => slot.lesson_date === day.date)).slots > 0 || openProjectClasses(props, day.date).length > 0),
    closures: closuresByDate.get(day.date) ?? [],
    day,
    projects: projects.filter((session) => session.date === day.date),
    total: withProjects(day.summary, projects.filter((session) => session.date === day.date)),
    name: `${day.weekdayLabel} ${day.dayOfMonth} ${thaiMonthsShort[Number(day.date.slice(5, 7)) - 1]}`,
  }));
}

const dayIsEmpty = ({ canAdd, canClose, closures, day, projects }: DayEntry) => !canAdd && !canClose && !closures.length && !day.slots.length && !projects.length;

/**
 * Phone list of days. Days in a row with nothing on them (and nothing to do) fold into one line,
 * so a quiet week is a few lines instead of a screen of "ไม่มีรอบ".
 */
function DayList({ days, empty, props, returnTo }: { days: DayEntry[]; empty: string; props: CalendarProps; returnTo: string }) {
  const venueName = (id: string | null) => props.venues.find((venue) => venue.id === id)?.name;
  const busy = days.some((entry) => !dayIsEmpty(entry));
  const runs: Array<DayEntry | DayEntry[]> = [];
  days.forEach((entry) => {
    const last = runs.at(-1);
    if (!dayIsEmpty(entry)) runs.push(entry);
    else if (Array.isArray(last)) last.push(entry);
    else runs.push([entry]);
  });
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white shadow-card">
      {busy ? null : <p className="p-4 text-sm text-ink-muted">{empty}</p>}
      {runs.map((run) =>
        Array.isArray(run) ? (
          busy ? (
            <p className="border-b border-line px-3 py-2.5 text-sm text-ink-subtle last:border-b-0" key={run[0].day.date}>
              {run.length === 1 ? run[0].name : `${run[0].name} – ${run.at(-1)?.name}`} · ไม่มีรอบ
            </p>
          ) : null
        ) : (
          <section aria-label={formatThaiDateLong(run.day.date)} className={`border-b border-line p-3 last:border-b-0 ${run.day.isPast ? "bg-canvas" : ""}`} key={run.day.date}>
            <header className="flex min-h-10 items-center justify-between gap-2">
              <h3 className={`text-sm font-semibold ${run.day.isToday ? "text-brand-600" : "text-ink"}`}>
                {run.name}
                {run.day.isToday ? <span className="ml-1 text-xs font-medium">(วันนี้)</span> : null}
                <span className="ml-2 text-xs font-normal tabular-nums text-ink-subtle">{run.total.slots ? `${run.total.slots} รอบ · ${run.total.taken}/${run.total.capacity} คน` : "ไม่มีรอบ"}</span>
              </h3>
              {run.canAdd ? (
                <button aria-label={`เพิ่มรอบ ${run.name}`} className={buttonClass("ghost", "sm")} data-add-slot={run.day.date} type="button">
                  + เพิ่มรอบ
                </button>
              ) : null}
            </header>
            {run.closures.map((closure) => (
              <p className="mb-2 rounded-md bg-neutral-bg px-2 py-1.5 text-xs text-ink-muted" key={closure.id}>
                <span className="font-semibold text-ink">งดเรียน{closure.venue_id ? ` ${venueName(closure.venue_id) ?? ""}` : ""}</span> · {closure.reason}
              </p>
            ))}
            {run.day.slots.length || run.projects.length ? (
              <div className="mt-1 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                {[...run.day.slots, ...run.projects]
                  .sort((a, b) => a.start_time.localeCompare(b.start_time))
                  .map((item) => ("href" in item ? <ProjectCard key={item.id} props={props} session={item} /> : <SlotCard key={item.id} props={props} slot={item} />))}
              </div>
            ) : null}
            {run.canClose ? (
              <div className="mt-1">
                <CloseDayButton day={run.day} props={props} returnTo={returnTo} />
              </div>
            ) : null}
          </section>
        ),
      )}
    </div>
  );
}

function WeekView({ props, returnTo }: { props: CalendarProps; returnTo: string }) {
  const week = buildWeek(props.slots, props.query.date, { today: props.today });
  const projects = props.projectSessions ?? [];
  const shown = [...week.days.flatMap((day) => day.slots), ...projects.filter((session) => week.days.some((day) => day.date === session.date))];
  const { from, hours } = gridHours(shown);
  const scale = gridScale(shown, from, hours);
  const venueName = (id: string | null) => props.venues.find((venue) => venue.id === id)?.name;
  const days = dayEntries(props, week.days);
  // On a phone a past day with nothing on it is only distance to scroll.
  const listedDays = days.filter(({ closures, day, projects: dayProjects }) => !day.isPast || day.slots.length || dayProjects.length || closures.length);
  const columns = { gridTemplateColumns: "3rem repeat(7, minmax(0, 1fr))" };

  return (
    <>
      <div className="hidden rounded-xl border border-line bg-white shadow-card lg:block">
        <div className="grid border-b border-line" style={columns}>
          <span />
          {days.map(({ canClose, closures, day, name, total }) => (
            <div className="min-w-0 border-l border-line px-1.5 py-2 text-center" key={day.date}>
              <h3 className={`text-sm font-semibold ${day.isToday ? "text-brand-600" : "text-ink"}`}>
                {name}
                {day.isToday ? <span className="sr-only"> (วันนี้)</span> : null}
              </h3>
              <p className="text-xs tabular-nums text-ink-subtle">{total.slots ? `${total.slots} รอบ · ${total.taken}/${total.capacity}` : "ว่าง"}</p>
              {closures.map((closure) => (
                <p className="mt-1 truncate rounded bg-neutral-bg px-1 text-xs text-ink-muted" key={closure.id} title={closure.reason}>
                  งดเรียน{closure.venue_id ? ` ${venueName(closure.venue_id) ?? ""}` : ""}
                </p>
              ))}
              {canClose ? <CloseDayButton day={day} props={props} returnTo={returnTo} /> : null}
            </div>
          ))}
        </div>
        <div className="grid" style={columns}>
          <div aria-hidden="true">
            {hours.map((hour) => (
              <p className="pr-1.5 pt-0.5 text-right text-xs tabular-nums text-ink-subtle" key={hour} style={{ height: `${scale.height(hour)}rem` }}>
                {String(hour).padStart(2, "0")}:00
              </p>
            ))}
          </div>
          {days.map(({ canAdd, day, name, projects: dayProjects }) => (
            <section aria-label={formatThaiDateLong(day.date)} className={`relative min-w-0 border-l border-line ${day.isToday ? "bg-brand-50/30" : day.isPast ? "bg-canvas" : ""}`} key={day.date}>
              {hours.map((hour) => {
                const time = `${String(hour).padStart(2, "0")}:00`;
                return canAdd ? (
                  <button
                    aria-label={`เพิ่มรอบ ${name} ${time}`}
                    className="group flex w-full items-center justify-center border-b border-line/60 text-xs font-semibold text-brand-600 transition hover:bg-brand-50 focus-visible:bg-brand-50"
                    data-add-slot={`${day.date}T${time}`}
                    key={hour}
                    style={{ height: `${scale.height(hour)}rem` }}
                    type="button"
                  >
                    <span className="opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">+ {time}</span>
                  </button>
                ) : (
                  <div className="border-b border-line/60" key={hour} style={{ height: `${scale.height(hour)}rem` }} />
                );
              })}
              {placeDay<(typeof day.slots)[number] | ProjectSession>([...day.slots, ...dayProjects], from).map((placed) =>
                "href" in placed.slot ? (
                  <GridProject key={placed.slot.id} placed={{ ...placed, slot: placed.slot }} props={props} scale={scale} />
                ) : (
                  <GridSlot key={placed.slot.id} placed={{ ...placed, slot: placed.slot }} props={props} scale={scale} />
                ),
              )}
            </section>
          ))}
        </div>
      </div>

      <div className="lg:hidden">
        <DayList days={listedDays} empty="สัปดาห์นี้ไม่มีรอบเรียน" props={props} returnTo={returnTo} />
      </div>
    </>
  );
}

function MonthView({ props, returnTo }: { props: CalendarProps; returnTo: string }) {
  const month = buildMonth(props.slots, props.query.date, { today: props.today });
  // Seven columns do not fit a phone: there the month is a list of the days that have something on.
  const listed = dayEntries(props, month.weeks.flat().filter((day) => day.inMonth)).filter((entry) => entry.day.slots.length || entry.projects.length || entry.closures.length);
  return (
    <>
    <div className="md:hidden">
      <DayList days={listed} empty="เดือนนี้ไม่มีรอบเรียน" props={props} returnTo={returnTo} />
    </div>
    <div className="hidden overflow-x-auto md:block">
      <div className="grid min-w-[44rem] grid-cols-7 gap-1.5">
        {month.weekdayLabels.map((label) => (
          <p className="px-2 pb-1 text-xs font-medium text-ink-subtle" key={label}>{label}</p>
        ))}
        {month.weeks.flat().map((day) => {
          const extra = day.slots.length - 3;
          const classes = (props.projectSessions ?? []).filter((session) => session.date === day.date);
          const total = withProjects(day.summary, classes);
          return (
            <div
              className={`min-h-28 min-w-0 rounded-lg border p-1.5 ${day.inMonth ? "bg-white" : "bg-canvas text-ink-subtle"} ${day.isToday ? "border-brand-600" : "border-line"}`}
              key={day.date}
            >
              <div className="flex items-center justify-between gap-1 px-0.5">
                <Link
                  aria-label={`ดูสัปดาห์ของ ${formatThaiDateLong(day.date)}`}
                  className={`text-sm font-semibold tabular-nums hover:underline ${day.isToday ? "text-brand-600" : day.inMonth ? "text-ink" : "text-ink-subtle"}`}
                  href={href(props, { date: day.date, view: "week" })}
                >
                  {day.dayOfMonth}
                </Link>
                {total.slots ? (
                  <span className={`text-xs font-medium tabular-nums ${day.summary.slots ? toneText[day.summary.tone] : "text-ink-muted"}`}>{total.taken}/{total.capacity}</span>
                ) : null}
              </div>
              <ul className="mt-1 grid gap-1">
                {classes.map((session) => (
                  <li key={session.id}>
                    <Link aria-label={projectLabel(session)} className={`block rounded border ${projectLook(session).card} px-1 py-0.5 text-xs leading-4 ${projectLook(session).name}`} href={classHref(props, session.id)} scroll={false}>
                      <span className="flex justify-between gap-1">
                        <span className="tabular-nums"><CheckedMark session={session} />{session.start_time}</span>
                        {waitingNote(session) ? <span className="shrink-0 font-medium">{waitingNote(session)}</span> : null}
                      </span>
                      {session.learners.length ? session.learners.map((learner, index) => <LearnerLine key={`${learner.name}-${index}`} learner={learner} />) : <span className={`block truncate ${projectLook(session).empty}`}>{learnersText(session)}</span>}
                    </Link>
                  </li>
                ))}
                {day.slots.slice(0, 3).map((slot) => (
                  <li key={slot.id}>
                    <Link
                      className={`flex items-center gap-1.5 truncate rounded px-1 py-0.5 text-xs transition hover:bg-brand-50 ${slot.status === "cancelled" ? "text-ink-subtle line-through" : "text-ink"}`}
                      href={href(props, { slot: slot.id })}
                      scroll={false}
                      title={`${slot.title} ${slot.fill.label}`}
                    >
                      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${toneBar[slot.fill.tone]}`} />
                      <span className="tabular-nums">{slot.start_time.slice(0, 5)}</span>
                      <span className="truncate">{slot.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {extra > 0 ? (
                <Link className="mt-0.5 block px-1 text-xs font-medium text-brand-600 hover:underline" href={href(props, { date: day.date, view: "week" })}>
                  อีก {extra} รอบ
                </Link>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
    </>
  );
}

const viewLabels: Record<CalendarView, string> = { list: "รายการ", month: "เดือน", week: "สัปดาห์" };

/** Toolbar + week / month grid. The list view is LessonsAdminSlotList. */
export function LessonsAdminCalendar(props: CalendarProps & { returnTo: string }) {
  const { query } = props;
  const grid = query.view === "month" ? buildMonth(props.slots, query.date, { today: props.today }) : buildWeek(props.slots, query.date, { today: props.today });
  const { label, summary } = grid;
  // Month view: only the month itself, as the club's own rounds are counted.
  const total = withProjects(summary, (props.projectSessions ?? []).filter((session) => query.view !== "month" || session.date.slice(0, 7) === query.date.slice(0, 7)));
  const filtered = Boolean(query.course || query.coach || query.venue);
  const ChevronPrev = ChevronLeft;

  return (
    <div className="grid gap-4">
      <CalendarToolbar props={props} />
      {query.view !== "list" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Link aria-label={query.view === "month" ? "เดือนก่อน" : "สัปดาห์ก่อน"} className={buttonClass("secondary", "sm")} href={href(props, { date: calendarStep(query.view, query.date, -1) })}>
            <ChevronPrev className="size-4" aria-hidden="true" />
          </Link>
          <Link aria-label={query.view === "month" ? "เดือนถัดไป" : "สัปดาห์ถัดไป"} className={buttonClass("secondary", "sm")} href={href(props, { date: calendarStep(query.view, query.date, 1) })}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
          <Link className={buttonClass("ghost", "sm")} href={href(props, { date: props.today })}>
            วันนี้
          </Link>
          <h2 className="ml-1 text-h3 font-semibold text-ink">{label}</h2>
          {filtered ? <StatusBadge tone="info">กรองอยู่</StatusBadge> : null}
          <p className="w-full text-sm tabular-nums text-ink-muted sm:ml-auto sm:w-auto">
            {total.slots ? `${total.slots} รอบ · จองแล้ว ${total.taken}/${total.capacity} ที่${summary.waitlist ? ` · คิวสำรอง ${summary.waitlist} คน` : ""}` : "ยังไม่มีรอบเรียนในช่วงนี้"}
          </p>
        </div>
      ) : null}
      {query.view === "month" ? <MonthView props={props} returnTo={props.returnTo} /> : query.view === "week" ? <WeekView props={props} returnTo={props.returnTo} /> : null}
      {query.view !== "list" ? <FillLegend rounds={!props.links || props.slots.length > 0} projects={[...new Set((props.projectSessions ?? []).map((session) => session.title))]} /> : null}
    </div>
  );
}

function FillLegend({ projects, rounds }: { projects: string[]; /** the club's own rounds have these colours */ rounds: boolean }) {
  const items: Array<{ label: string; tone: StatusTone }> = [
    { label: "ยังมีที่ว่าง", tone: "info" },
    { label: "ใกล้เต็ม / เต็ม (80% ขึ้นไป)", tone: "warning" },
    { label: "ยกเลิก / ฉบับร่าง", tone: "neutral" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="ความหมายของสี">
      {(rounds ? items : []).map((item) => (
        <li className="flex items-center gap-1.5" key={item.label}>
          <span aria-hidden="true" className={`size-2.5 rounded-full ${toneBar[item.tone]}`} />
          {item.label}
        </li>
      ))}
      {projects.length ? (
        <>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm border border-dashed border-success bg-success-bg" />
            {projects.length === 1 ? projects[0] : `คาบของโครงการ ${projects.length} โครงการ`} ผู้เรียนครบ
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm border border-dashed border-brand-600 bg-brand-50" />
            ยังไม่ครบ · กดที่คาบเพื่อดูรายชื่อและเช็กชื่อ
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm bg-success" />
            เรียนแล้ว เช็กชื่อครบ
          </li>
        </>
      ) : null}
    </ul>
  );
}

function CalendarToolbar({ props }: { props: CalendarProps }) {
  const { query } = props;
  // A filter with nothing to choose between is left out.
  const filters = [
    { allLabel: "ทุกคอร์ส", label: "กรองคอร์ส", name: "course", options: props.programs.map((item) => ({ label: item.name, value: item.id })), value: query.course },
    { allLabel: "ผู้สอนทุกคน", label: "กรองผู้สอน", name: "coach", options: props.coaches.map((item) => ({ label: item.nickname ? `${item.full_name} (${item.nickname})` : item.full_name, value: item.id })), value: query.coach },
    { allLabel: "ทุกสถานที่", label: "กรองสถานที่", name: "venue", options: props.venues.map((item) => ({ label: item.name, value: item.id })), value: query.venue },
  ].filter((filter) => filter.options.length > 1 || filter.value);
  return (
    <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
      <nav aria-label="มุมมองปฏิทิน" className="grid auto-cols-fr grid-flow-col rounded-lg border border-line bg-white p-0.5 md:flex">
        {(props.links ? (["week", "month"] as const) : (["week", "month", "list"] as const)).map((view) => (
          <Link
            aria-current={query.view === view ? "page" : undefined}
            className={`inline-flex h-11 items-center justify-center rounded-md px-3 text-sm font-semibold transition sm:h-9 ${query.view === view ? "bg-brand-600 text-white" : "text-ink-muted hover:text-brand-600"}`}
            href={href(props, { view })}
            key={view}
          >
            {viewLabels[view]}
          </Link>
        ))}
      </nav>
      {filters.length ? (
        <div className="flex gap-2 overflow-x-auto md:flex-wrap md:overflow-visible">
          {filters.map((filter) => (
            <FilterSelect key={filter.name} {...filter} resets={["slot"]} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** รายการ: every round from 30 days back (same window as the CSV), each row opens the panel. */
export function LessonsAdminSlotList({ from, limit, props }: { from: string; limit: number; props: CalendarProps }) {
  const DownloadIcon = appIcons.download;
  const dates = [...new Set(props.slots.map((slot) => slot.lesson_date))].sort();
  return (
    <section className="rounded-xl border border-line bg-white shadow-card">
      <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-h3 font-semibold text-ink">รอบเรียน {props.slots.length} รอบ</h2>
          <p className="mt-1 text-sm text-ink-muted">
            ตั้งแต่ {formatThaiDateShort(from)}
            {props.slots.length >= limit ? ` · แสดง ${limit} รอบแรก` : ""} · รอบที่เก่ากว่านี้ดูได้ในรายงานและไฟล์ CSV
          </p>
        </div>
        {!props.bypass ? (
          <a className={`${buttonSecondary} w-fit shrink-0`} href="/admin/lessons/export">
            <DownloadIcon className="size-4" aria-hidden="true" />
            ดาวน์โหลดรายชื่อ (CSV)
          </a>
        ) : null}
      </div>
      {props.slots.length ? (
        <>
          <div className="hidden grid-cols-[minmax(0,1.8fr)_minmax(0,0.8fr)_minmax(0,1fr)_6rem] gap-4 border-b border-line bg-canvas px-5 py-2 text-xs font-medium text-ink-subtle lg:grid" aria-hidden="true">
            <span>รอบเรียน</span>
            <span>เวลา</span>
            <span>ที่นั่ง</span>
            <span />
          </div>
          {dates.map((date) => (
            <div key={date}>
              <h3 className="border-b border-line bg-canvas px-5 py-2 text-sm font-semibold text-ink">{formatThaiDateShort(date)}</h3>
              <ul className="divide-y divide-line border-b border-line">
                {props.slots.filter((slot) => slot.lesson_date === date).map((slot) => {
                  const fill = slotFill(slot);
                  const full = slot.status === "open" && fill.level === "full";
                  const flag = slot.status === "cancelled" ? undefined : props.coachFlags?.[slot.id];
                  return (
                    <li className="grid gap-2 px-5 py-3 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,0.8fr)_minmax(0,1fr)_6rem] lg:items-center lg:gap-4" key={slot.id}>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-ink">{slot.title}</p>
                          <StatusBadge kind="lesson" status={full ? "full" : slot.status}>{full ? "เต็มแล้ว" : (lessonSlotStatusLabels[slot.status] ?? slot.status)}</StatusBadge>
                          {flag ? (
                            <StatusBadge tone={flag.state === "needs_coach" ? "danger" : "warning"}>
                              {flag.state === "needs_coach" ? "ต้องหาผู้สอนแทน" : `${coachRequestKindLabels[flag.kind]} · รออนุมัติ`}
                            </StatusBadge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-sm text-ink-muted">
                          {orUnset(slot.program_name)} · {orUnset(slot.coach_name, "ไม่ระบุผู้สอน")} · {orUnset(slot.venue, "ไม่ระบุสถานที่")}
                        </p>
                      </div>
                      <p className="text-sm tabular-nums text-ink">
                        <span className="text-ink-subtle lg:hidden">เวลา </span>
                        {formatTimeRange(slot.start_time, slot.end_time)}
                      </p>
                      <div className="text-sm tabular-nums text-ink">
                        <span className="text-ink-subtle lg:hidden">ที่นั่ง </span>
                        {fill.label}
                        <FillBar fill={fill} />
                      </div>
                      <Link className={`${buttonClass("secondary", "sm")} w-fit`} href={href(props, { slot: slot.id })} scroll={false}>
                        รายชื่อ
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-ink-muted">ยังไม่มีรอบเรียนตั้งแต่ {formatThaiDateShort(from)}</p>
      )}
    </section>
  );
}

/** Closures in the shown range, under the calendar. */
export function LessonsAdminClosureList({ closures, venues }: { closures: LessonClosure[]; venues: LessonVenue[] }) {
  if (!closures.length) return null;
  return (
    <section className="rounded-xl border border-line bg-white shadow-card">
      <h2 className="border-b border-line px-5 py-3 text-h3 font-semibold text-ink">วันงดเรียนในช่วงนี้</h2>
      <ul className="divide-y divide-line">
        {closures.map((closure) => (
          <li className="grid gap-1 px-5 py-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center sm:gap-4" key={closure.id}>
            <span className="font-semibold text-ink">{formatThaiDateShort(closure.closure_date)}</span>
            <span className="text-ink-muted">
              {closure.venue_id ? `${venues.find((venue) => venue.id === closure.venue_id)?.name ?? UNSET} · ` : "ทั้งชมรม · "}
              {closure.reason}
            </span>
            <span className="text-xs tabular-nums text-ink-subtle">
              ยกเลิก {closure.slots_cancelled} รอบ · คืนเครดิต {closure.credits_refunded} ครั้ง · แจ้ง {closure.members_notified} คน
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
