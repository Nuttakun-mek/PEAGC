import Link from "next/link";
import { ArrowRightLeft, CalendarOff, ChevronRight, Clock3, MapPin, UserRoundX, UsersRound } from "lucide-react";

import { CoachHeader } from "@/components/coach-header";
import { CoachOpenSlots } from "@/components/coach-open-slots";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { CoachRequestItem } from "@/components/lessons-coach-requests";
import { formatTimeRange } from "@/components/lesson-slot-table";
import { DayBoard, DayNav } from "@/components/hh69/day-board";
import { Hh69AbsenceList } from "@/components/hh69/absence-list";
import { Hh69CoachClassPanel } from "@/components/hh69/coach-class-panel";
import { LessonsAdminCalendar } from "@/components/lessons-admin-calendar";
import { LessonsAdminDrawer } from "@/components/lessons-admin-dialog";
import { MemberSection } from "@/components/member-section";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { DateField } from "@/components/ui/date-fields";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatBaht, formatThaiDateLong, formatThaiDateShort, formatThaiDateTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { addDays, bangkokDate } from "@/lib/lessons/booking";
import {
  type CoachRequestRow,
  applySampleNeedsCoach,
  adminCoachQueue,
  coachRequestColumns,
  coachRequestFlags,
  coachRequestKindLabels,
  coachRequestSlotColumns,
  coachRequestStatusMessages,
  isRequestableSlot,
  sampleCoachRequests,
} from "@/lib/lessons/coach-requests";
import { type RawCoachRequest, withRequestClasses } from "@/lib/lessons/coach-request-load";
import type { AbsenceRow } from "@/lib/hh69/absence-streak";
import { hh69LoadCoachAbsences } from "@/lib/hh69/absence-streak-load";
import { loadClassLearners } from "@/lib/hh69/class-learners";
import { type ClassNote, loadClassNotes } from "@/lib/hh69/class-notes";
import { type CoachChange, type CoachClass, coachCalendarClasses, coachChangeText, coachClass, coachTaught, sampleCoachClass } from "@/lib/hh69/coach-calendar";
import { loadClassCheckinMinutes, loadCoachChanges, loadCoachClasses } from "@/lib/hh69/coach-calendar-load";
import { type DayClass, dayParam, sampleDay } from "@/lib/hh69/day-board";
import { loadDay } from "@/lib/hh69/day-board-load";
import { HH69_CHECKIN_MINUTES, hh69SessionResults } from "@/lib/hh69/session-plan";
import { hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { classQrOpen } from "@/lib/hh69/class-checkin";
import { loadClassQrUrl } from "@/lib/hh69/class-checkin-load";
import { type CoachAway, type CoachAwayConflict, awayDayCount, coachAwayStatusMessages, upcomingAway } from "@/lib/lessons/coach-away";
import { loadAwayConflicts, loadCoachAway } from "@/lib/lessons/coach-away-load";
import { coachOpenStatusMessages } from "@/lib/lessons/coach-open";
import { teachingPay } from "@/lib/lessons/coach-pay";
import { loadCoachRate, loadMyCoachPayRuns, type MyCoachPayRun } from "@/lib/lessons/coach-pay-load";
import { rpcErrorMessage } from "@/lib/lessons/errors";
import { formatMonthLabel, monthRange, slotFill, weekRange } from "@/lib/lessons/calendar";
import { type CalendarQuery, isUuid, parseCalendarQuery } from "@/lib/lessons/admin";
import { type ProjectSession, SAMPLE_PROJECT_SESSION_ID, sampleProjectSessions } from "@/lib/lessons/project-sessions";
import { coachSchedule, formatHours, monthlyTeaching, previousMonth } from "@/lib/lessons/coach-view";
import { lessonSampleData } from "@/lib/lessons/sample-data";
import type { LessonSlotRow } from "@/lib/lessons/types";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { addCoachAway, removeCoachAway } from "./actions";
import { coachLabel, coachProblemText, resolveCoachPortal } from "./portal";

type PageProps = {
  /** view / date / class: the calendar and the class open in its panel; day: "วันนี้ใครเรียน" */
  searchParams: Promise<{ bypass?: string; class?: string; coach?: string; date?: string; day?: string; error?: string; status?: string; view?: string }>;
};

type CoachSlot = LessonSlotRow & { program_id: string; program_name: string | null; title: string };

type Attendance = { attended: number; noShow: number; seats: number };

const CalendarIcon = appIcons.calendar;
const CoachIcon = appIcons.coach;

const slotColumns =
  "id, title, lesson_date, start_time, end_time, capacity, waitlist_capacity, status, booked_count, seats_taken, waitlist_count, venue, bay_label, coach_id, program_id, lesson_programs(name)";

/** One timestamp per request (server component), so every rule on the page uses the same "now". */
function requestTime() {
  return Date.now();
}

function lastDayOfMonth(month: string) {
  const [year, index] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const next = index === 12 ? `${year + 1}-01-01` : `${year}-${String(index + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}

export default async function CoachPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const portal = await resolveCoachPortal(params, "/coach");
  const now = requestTime();
  const today = bangkokDate(now);
  const month = today.slice(0, 7);
  const lastMonth = previousMonth(month);
  const from = `${lastMonth}-01`;
  const to = [addDays(today, 13), lastDayOfMonth(month)].sort().at(-1) as string;
  const parsed = parseCalendarQuery(params, today);
  const query: CalendarQuery = { ...parsed, coach: "", course: "", slot: "", venue: "", view: parsed.view === "month" ? "month" : "week" };
  const range = query.view === "month" ? monthRange(query.date) : weekRange(query.date);
  const classId = isUuid(params.class) ? params.class : "";

  // Every project class of a day with everyone's name, for instructors and lesson staff.
  const boardDay = dayParam(params.day, today);
  let board: DayClass[] | null = null;
  if (portal.isBypass) board = sampleDay(boardDay, "coach");
  else if (portal.supabase && (portal.coach || portal.isStaff)) board = (await loadDay(portal.supabase, boardDay, portal.isStaff ? "staff" : "coach")).classes;
  const boardHref = (day: string) =>
    `/coach?${new URLSearchParams({ day, ...(params.coach ? { coach: params.coach } : {}), ...(portal.isBypass ? { bypass: "admin" } : {}) }).toString()}#all-classes`;

  let slots: CoachSlot[] = [];
  const attendance = new Map<string, Attendance>();
  let loadFailed = false;
  let requests: CoachRequestRow[] = [];
  let requestsAvailable = true;
  let coachNames = new Map<string, string>();
  let calendarSlots: CoachSlot[] = [];
  let classes: ProjectSession[] = [];
  // ขาดเรียนติดกัน in the instructor's own classes
  let absences: AbsenceRow[] = [];
  let classPanel: { checkinMinutes: number; item: CoachClass; notes: Map<string, ClassNote>; qr: string | null } | null = null;
  // วันที่ไม่ว่าง: days still to come, and the classes or rounds that sit on them.
  let away: CoachAway[] = [];
  let awayClashes: CoachAwayConflict[] = [];
  // Baht per teaching hour; null = not set (the hours show without pay).
  let rate: number | null = null;
  let payRuns: MyCoachPayRun[] = [];
  let standIns: { full_name: string; id: string; nickname: string | null }[] = [];
  let changes: CoachChange[] = [];
  let taught: ReturnType<typeof coachTaught> = [];

  if (portal.coach && portal.isBypass) {
    const sample = lessonSampleData(today);
    const names = new Map(sample.programs.map((program) => [program.id, program.name]));
    requests = sampleCoachRequests(today);
    coachNames = new Map(sample.coaches.map((coach) => [coach.id, coachLabel(coach)]));
    slots = applySampleNeedsCoach(sample.slots, requests)
      .filter((slot) => slot.coach_id === portal.coach?.id)
      .map((slot) => ({ ...slot, program_id: slot.program_id ?? "", title: slot.title ?? "", program_name: slot.program_id ? (names.get(slot.program_id) ?? null) : null }));
    const rosterSlot = slots.find((slot) => slot.lesson_date === today && slot.status !== "cancelled");
    if (rosterSlot) attendance.set(rosterSlot.id, { attended: 1, noShow: 0, seats: 4 });
    calendarSlots = slots.filter((slot) => slot.lesson_date >= range.from && slot.lesson_date <= range.to);
    classes = sampleProjectSessions(today);
    if (classId === SAMPLE_PROJECT_SESSION_ID) classPanel = { checkinMinutes: HH69_CHECKIN_MINUTES, item: sampleCoachClass(classId, today), notes: new Map(), qr: null };
    away = [{ coach_id: portal.coach.id, ends_on: addDays(today, 11), id: "sample-away", reason: "ตัวอย่าง: ไปต่างจังหวัด", starts_on: addDays(today, 10) }];
    rate = 400;
  } else if (portal.coach && portal.supabase) {
    const supabase = portal.supabase;
    const coach = portal.coach;
    const db = supabase.schema("hh69");
    const ownId = portal.isStaff && params.coach === coach.id ? coach.id : null;
    const loadSlots = async (first: string, last: string): Promise<{ failed: boolean; slots: CoachSlot[] }> => {
      const { data, error } = await supabase
        .from("lesson_slots")
        .select(slotColumns)
        .eq("coach_id", coach.id)
        .is("archived_at", null)
        .gte("lesson_date", first)
        .lte("lesson_date", last)
        .order("lesson_date", { ascending: true })
        .order("start_time", { ascending: true })
        .limit(500);
      if (error && classifyDbError(error) !== "schema-outdated") logDbError("coach.page slots", error);
      const slots = ((data ?? []) as Array<CoachSlot & { lesson_programs?: { name: string | null } | { name: string | null }[] | null }>).map(({ lesson_programs, ...slot }) => ({
        ...slot,
        program_name: (Array.isArray(lesson_programs) ? lesson_programs[0]?.name : lesson_programs?.name) ?? null,
      }));
      return { failed: Boolean(error), slots };
    };
    const [listed, shown, taughtClasses, shownClasses, moved, awayRows, clashes, coachRate, myPayRuns] = await Promise.all([
      loadSlots(from, to),
      loadSlots(range.from, range.to),
      loadCoachClasses(db, ownId, from, lastDayOfMonth(month)),
      loadCoachClasses(db, ownId, range.from, range.to),
      loadCoachChanges(db, ownId),
      loadCoachAway(supabase, coach.id, today),
      loadAwayConflicts(supabase, coach.club_id, coach.id),
      loadCoachRate(supabase, coach.id),
      loadMyCoachPayRuns(supabase, coach.id),
    ]);
    away = awayRows;
    awayClashes = clashes;
    rate = coachRate;
    payRuns = myPayRuns;
    slots = listed.slots;
    calendarSlots = shown.slots;
    changes = moved;
    taught = coachTaught(taughtClasses.rows, coach.id);
    loadFailed = listed.failed || shown.failed || taughtClasses.failed || shownClasses.failed;
    const learners = await loadClassLearners(db, shownClasses.rows.map((row) => row.session_id));
    classes = coachCalendarClasses(shownClasses.rows, learners, coachLabel(coach));
    absences = (await hh69LoadCoachAbsences(db, coach.id, now)).rows;
    const opened = classId ? coachClass(shownClasses.rows, learners, classId) : null;
    if (opened) {
      const [checkinMinutes, notes] = await Promise.all([loadClassCheckinMinutes(db, classId), loadClassNotes(db, [classId])]);
      // The QR is made only while check-in is open (hh69.class_checkin_token says the same).
      const qr = classQrOpen(opened, now, checkinMinutes) ? await loadClassQrUrl(db, classId) : null;
      classPanel = { checkinMinutes, item: opened, notes, qr };
    }

    const scheduleIds = slots.filter((slot) => slot.lesson_date >= today && slot.lesson_date <= addDays(today, 6)).map((slot) => slot.id);
    if (scheduleIds.length) {
      const { data: bookings, error: bookingsError } = await portal.supabase
        .from("lesson_bookings")
        .select("slot_id, status")
        .in("slot_id", scheduleIds)
        .in("status", ["booked", "offered", "attended", "no_show"]);
      if (bookingsError) logDbError("coach.page bookings", bookingsError);
      for (const row of (bookings ?? []) as Array<{ slot_id: string; status: string }>) {
        const entry = attendance.get(row.slot_id) ?? { attended: 0, noShow: 0, seats: 0 };
        entry.seats += 1;
        if (row.status === "attended") entry.attended += 1;
        if (row.status === "no_show") entry.noShow += 1;
        attendance.set(row.slot_id, entry);
      }
    }

    // Leave / swap requests of this coach (migration 20261126090000; the list hides until it is applied).
    const [requestResult, coachesResult] = await Promise.all([
      portal.supabase
        .from("lesson_coach_requests")
        .select(`${coachRequestColumns}, lesson_slots(${coachRequestSlotColumns})`)
        .eq("coach_id", portal.coach.id)
        .order("created_at", { ascending: false })
        .limit(20),
      portal.supabase.from("lesson_coaches").select("id, full_name, nickname, status, archived_at").eq("club_id", portal.coach.club_id).order("full_name"),
    ]);
    if (requestResult.error) {
      requestsAvailable = false;
      if (classifyDbError(requestResult.error) !== "schema-outdated") logDbError("coach.page requests", requestResult.error);
    }
    requests = await withRequestClasses(portal.supabase, (requestResult.data ?? []) as unknown as RawCoachRequest[]);
    const allCoaches = (coachesResult.data ?? []) as Array<{ archived_at: string | null; full_name: string; id: string; nickname: string | null; status: string }>;
    coachNames = new Map(allCoaches.map((coach) => [coach.id, coachLabel(coach)]));
    standIns = allCoaches.filter((item) => item.status === "active" && !item.archived_at && item.id !== coach.id);
  }

  const schedule = coachSchedule(slots, today, 7);
  const coachId = portal.coach?.id ?? "";
  const thisMonth = monthlyTeaching([...slots, ...taught], coachId, month, now);
  const previous = monthlyTeaching([...slots, ...taught], coachId, lastMonth, now);
  const viewingOther = portal.isStaff && portal.coach && params.coach === portal.coach.id;
  const coachQuery = viewingOther ? `?coach=${portal.coach?.id}` : portal.isBypass ? "?bypass=admin" : "";
  const pendingBySlot = new Map(requests.filter((row) => row.status === "pending").map((row) => [row.slot_id, row]));
  // Recent requests: everything still waiting plus decisions of the last 30 days.
  const recentFrom = addDays(today, -30);
  const shownRequests = requests.filter((row) => row.status === "pending" || (row.decided_at ?? row.created_at).slice(0, 10) >= recentFrom);
  const canAsk = !viewingOther && requestsAvailable;
  const message = params.status ? (coachRequestStatusMessages[params.status] ?? coachAwayStatusMessages[params.status] ?? coachOpenStatusMessages[params.status]) : undefined;
  const shownAway = upcomingAway(away, today);
  // Staff looking at an instructor may add and remove their days too; the preview only shows them.
  const canEditAway = !portal.isBypass;
  const checkinResult = params.status?.startsWith("hh69-") ? params.status.slice(5) : null;
  const errorText = params.error ? rpcErrorMessage(params.error, "บันทึกไม่สำเร็จ ลองอีกครั้ง") : null;

  /** The calendar's own addresses: same instructor, same page. */
  const calendarHref = (patch: Partial<CalendarQuery>, openClass = "") => {
    const next = { ...query, ...patch };
    const search = new URLSearchParams({
      ...(viewingOther ? { coach: coachId } : {}),
      ...(portal.isBypass ? { bypass: "admin" } : {}),
      ...(next.view === "month" ? { view: "month" } : {}),
      ...(next.date === today ? {} : { date: next.date }),
      ...(openClass ? { class: openClass } : {}),
    }).toString();
    return `/coach${search ? `?${search}` : ""}`;
  };

  const slotLink = (slot: CoachSlot) => {
    const fill = slotFill(slot);
    const marks = attendance.get(slot.id);
    const cancelled = slot.status === "cancelled";
    const pending = pendingBySlot.get(slot.id);
    const askable = canAsk && !pending && isRequestableSlot(slot, now);
    return (
      <li className="grid gap-1" key={slot.id}>
        <Link
          className={`flex items-center gap-3 rounded-xl border p-4 transition ${cancelled ? "border-line bg-canvas" : "border-line bg-white hover:border-brand-600/50 hover:shadow-card"}`}
          href={`/coach/slots/${slot.id}${coachQuery}`}
        >
          <div className="min-w-0 flex-1">
            <p className="text-h3 font-semibold tabular-nums text-ink">{formatTimeRange(slot.start_time, slot.end_time)}</p>
            <p className="text-base text-ink">{slot.title}</p>
            {slot.program_name && slot.program_name !== slot.title ? <p className="text-sm text-ink-muted">{slot.program_name}</p> : null}
            <div className="mt-1.5 grid gap-1 text-sm text-ink-muted">
              <p className="flex items-start gap-1.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                {slot.venue || "รอแจ้งสนาม"}
              </p>
              <p className="flex items-start gap-1.5 tabular-nums">
                <UsersRound className="mt-0.5 size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                ผู้เรียน {fill.label}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            {cancelled ? (
              <StatusBadge kind="lesson" status="cancelled">
                ยกเลิกรอบ
              </StatusBadge>
            ) : pending ? (
              <StatusBadge tone="warning">{coachRequestKindLabels[pending.kind]} · รออนุมัติ</StatusBadge>
            ) : marks && marks.seats ? (
              <StatusBadge tone={marks.attended + marks.noShow >= marks.seats ? "success" : "neutral"}>
                เช็กชื่อ {marks.attended + marks.noShow}/{marks.seats}
              </StatusBadge>
            ) : null}
            <ChevronRight className="size-5 text-ink-subtle" aria-hidden="true" />
          </div>
        </Link>
        {askable ? (
          <Link
            className="inline-flex min-h-11 w-fit items-center gap-1.5 self-end px-1 text-sm font-semibold text-brand-600 underline-offset-4 hover:underline"
            href={`/coach/slots/${slot.id}${coachQuery}#coach-request`}
          >
            <UserRoundX className="size-4" aria-hidden="true" />
            ขอลา / ขอสลับ
          </Link>
        ) : null}
      </li>
    );
  };

  const dayBoard = board ? (
      <MemberSection className="scroll-mt-4" description="ทุกคาบของโครงการ เห็นชื่อผู้เรียนทุกคน" icon={UsersRound} id="all-classes" title="วันนี้ใครเรียน">
        <div className="grid gap-4">
          <DayNav day={boardDay} href={boardHref} today={today} />
          <DayBoard classes={board} coachPage={{ coachId: viewingOther ? coachId : null, staff: portal.isStaff }} day={boardDay} disabled={portal.isBypass} nowMs={now} viewer="coach" />
        </div>
      </MemberSection>
    ) : null;

  return (
    <main className="min-h-screen bg-canvas px-4 pb-10 pt-5 text-ink sm:px-6">
      <div className="mx-auto grid w-full max-w-6xl gap-5">
        <CoachHeader code={portal.coach ? portal.codes.get(portal.coach.id) : undefined} hasMemberRow={portal.hasMemberRow} isBypass={portal.isBypass} isStaff={portal.isStaff} name={portal.displayName} />
        <span className="sr-only" id="coach-content" tabIndex={-1} />
        <PageHeader
          description={portal.coach ? (viewingOther ? ["ผู้สอน", coachLabel(portal.coach), portal.codes.get(portal.coach.id)].filter(Boolean).join(" ") : formatThaiDateLong(today)) : undefined}
          title={viewingOther ? "ตารางสอน" : "ตารางสอนของฉัน"}
        />
        {portal.isBypass ? <StatusBanner tone="warning">โหมดทดลอง ข้อมูลในหน้านี้เป็นตัวอย่าง</StatusBanner> : null}
        {message ? (
          <StatusBanner floating tone={params.status === "away-added-clash" ? "warning" : "success"}>
            {message}
          </StatusBanner>
        ) : null}
        {checkinResult ? (
          <StatusBanner floating tone={["marked", "note-removed", "note-saved", "unchanged"].includes(checkinResult) ? "success" : "error"}>
            {hh69SessionResults[checkinResult] ?? "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"}
          </StatusBanner>
        ) : null}
        {errorText ? (
          <StatusBanner floating tone="error">
            {errorText}
          </StatusBanner>
        ) : null}

        {portal.isStaff && portal.coaches.length ? (
          <form className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-end" method="get">
            <div className="min-w-0 flex-1">
              <label className={fieldLabel} htmlFor="coach-picker">
                ดูตารางของผู้สอน
              </label>
              <select className={fieldInputClass("lg")} defaultValue={portal.coach?.id ?? ""} id="coach-picker" name="coach">
                <option disabled value="">
                  เลือกผู้สอน
                </option>
                {portal.coaches.map((coach) => (
                  <option key={coach.id} value={coach.id}>
                    {[portal.codes.get(coach.id), coachLabel(coach)].filter(Boolean).join(" · ")}
                    {coach.status !== "active" ? " (พักการสอน)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <button className={buttonClass("secondary", "lg")} type="submit">
              ดูตาราง
            </button>
          </form>
        ) : null}

        {portal.problem === "pick-coach" && !portal.coaches.length ? (
          <StatusBanner title="ยังไม่มีรายชื่อผู้สอน" tone="info">
            ตั้งผู้สอนได้ที่ รายชื่อสมาชิก &gt; แก้ไข &gt; ประเภทสมาชิก
          </StatusBanner>
        ) : portal.problem ? (
          <StatusBanner title={coachProblemText[portal.problem].title} tone={portal.problem === "schema-outdated" ? "error" : "info"}>
            {coachProblemText[portal.problem].body}
          </StatusBanner>
        ) : null}
        {loadFailed ? <StatusBanner tone="error">โหลดตารางสอนไม่สำเร็จ ลองโหลดหน้าใหม่</StatusBanner> : null}

        {dayBoard}

        {portal.coach ? (
          <>
            <MemberSection className="scroll-mt-4" description="กดที่คาบเพื่อดูรายชื่อ เบอร์โทร เช็กชื่อ จดบันทึก และขอลา" icon={CalendarIcon} id="calendar" title="ปฏิทินสอน">
              <LessonsAdminCalendar
                bypass={portal.isBypass}
                closures={[]}
                coachFlags={coachRequestFlags(adminCoachQueue(requests.filter((row) => row.session_id), now))}
                coaches={[]}
                links={{ class: (id) => calendarHref({}, id), to: (patch) => (patch.slot ? `/coach/slots/${patch.slot}${coachQuery}` : `${calendarHref(patch)}#calendar`) }}
                programs={[]}
                projectSessions={classes}
                query={query}
                returnTo={calendarHref({})}
                selectedClass={classId}
                slots={calendarSlots}
                today={today}
                v2={false}
                venues={[]}
              />
            </MemberSection>

            {classPanel ? (
              <LessonsAdminDrawer closeHref={calendarHref({})} title={`ผู้เรียนในคาบ ${classPanel.item.cohort_title}`}>
                <Hh69CoachClassPanel
                  ask={canAsk ? { coaches: standIns, names: coachNames, pending: pendingBySlot.get(classPanel.item.session_id) } : null}
                  checkinMinutes={classPanel.checkinMinutes}
                  closeHref={calendarHref({})}
                  disabled={portal.isBypass}
                  item={classPanel.item}
                  notes={classPanel.notes}
                  nowMs={now}
                  qr={classPanel.qr}
                  returnTo={calendarHref({}, classPanel.item.session_id)}
                />
              </LessonsAdminDrawer>
            ) : null}

            {absences.length ? <Hh69AbsenceList groupLabel={() => null} rows={absences} /> : null}

            {changes.length ? (
              <MemberSection description="14 วันที่ผ่านมา" icon={ArrowRightLeft} id="changes" title="ผู้เรียนย้ายเข้าออกคาบของคุณ">
                <ul className="divide-y divide-line">
                  {changes.map((change) => (
                    <li className="py-3 text-base first:pt-0 last:pb-0" key={change.id}>
                      <p className="font-semibold text-ink">{change.learner}</p>
                      <p className="tabular-nums text-ink">{coachChangeText(change)}</p>
                      <p className="text-sm tabular-nums text-ink-muted">{formatThaiDateTime(change.at)}</p>
                    </li>
                  ))}
                </ul>
              </MemberSection>
            ) : null}

            {/* The club's own rounds (not project classes): roster, lesson notes and leave requests. */}
            {schedule.today.length || schedule.later.length ? (
              <MemberSection description="7 วันนี้ กดที่รอบเพื่อเช็กชื่อและจดบันทึก" icon={Clock3} id="week" title="รอบเรียนของชมรม">
                <div className="grid gap-5">
                  {[...(schedule.today.length ? [{ date: today, slots: schedule.today }] : []), ...schedule.later].map((day) => (
                    <section aria-label={formatThaiDateLong(day.date)} key={day.date}>
                      <h3 className="mb-2 text-base font-semibold text-ink">
                        {day.date === today ? "วันนี้ · " : ""}
                        {formatThaiDateLong(day.date)}
                      </h3>
                      <ul className="grid gap-3 md:grid-cols-2">{day.slots.map(slotLink)}</ul>
                    </section>
                  ))}
                </div>
              </MemberSection>
            ) : null}

            {portal.coach && portal.supabase && !viewingOther && !portal.isBypass ? (
              <CoachOpenSlots clubId={portal.coach.club_id} coachId={portal.coach.id} supabase={portal.supabase} today={today} />
            ) : null}

            <MemberSection
              className="scroll-mt-4"
              description="แจ้งล่วงหน้าวันที่สอนไม่ได้ เจ้าหน้าที่จะไม่จัดคาบหรือรอบสอนให้ในวันนั้น"
              icon={CalendarOff}
              id="away"
              title="วันที่ไม่ว่าง"
            >
              <div className="grid gap-4">
                {awayClashes.length ? (
                  <StatusBanner title={`วันที่ไม่ว่างมีคาบสอนอยู่ ${awayClashes.length} คาบ`} tone="warning">
                    <p>เจ้าหน้าที่ได้รับแจ้งแล้วและจะหาผู้สอนแทน หรือกดที่คาบเพื่อขอลาเอง</p>
                    <ul className="mt-1 grid gap-1">
                      {awayClashes.map((row) => (
                        <li key={`${row.kind}-${row.item_id}`}>
                          <Link
                            className="inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-4 hover:underline"
                            href={row.kind === "class" ? calendarHref({ date: hh69BangkokDate(row.starts_at) ?? today }, row.item_id) : `/coach/slots/${row.item_id}${coachQuery}`}
                          >
                            {formatThaiDateShort(hh69BangkokDate(row.starts_at))} {hh69BangkokClock(row.starts_at)} น. · {row.title}
                            <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </StatusBanner>
                ) : null}
                {shownAway.length ? (
                  <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                    {shownAway.map((row) => {
                      const span = row.ends_on === row.starts_on ? formatThaiDateShort(row.starts_on) : `${formatThaiDateShort(row.starts_on)} – ${formatThaiDateShort(row.ends_on)}`;
                      return (
                        <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3" key={row.id}>
                          <div className="min-w-0">
                            <p className="text-base font-semibold text-ink">{span}</p>
                            <p className="text-sm text-ink-muted">
                              {awayDayCount(row)} วัน{row.reason ? ` · ${row.reason}` : ""}
                            </p>
                          </div>
                          {canEditAway ? (
                            <form action={removeCoachAway}>
                              <input name="awayId" type="hidden" value={row.id} />
                              {viewingOther ? <input name="coach" type="hidden" value={coachId} /> : null}
                              <ConfirmSubmitButton
                                aria-label={`ลบวันที่ไม่ว่าง ${span}`}
                                className={`${buttonClass("ghost", "sm")} min-h-11`}
                                confirmLabel="ลบ"
                                message={`ลบวันที่ไม่ว่าง ${span}? เจ้าหน้าที่จะจัดคาบให้วันนั้นได้อีก`}
                                title="ลบวันที่ไม่ว่าง"
                              >
                                ลบ
                              </ConfirmSubmitButton>
                            </form>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-base text-ink-muted">ยังไม่ได้แจ้งวันที่ไม่ว่าง</p>
                )}
                {canEditAway ? (
                  <details className="group/away rounded-xl border border-line bg-white">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-base font-semibold text-brand-600 [&::-webkit-details-marker]:hidden">
                      <CalendarOff aria-hidden="true" className="size-5" />
                      แจ้งวันที่ไม่ว่าง
                    </summary>
                    <form action={addCoachAway} className="grid gap-4 px-4 pb-4 pt-1">
                      {viewingOther ? <input name="coach" type="hidden" value={coachId} /> : null}
                      <div className="grid gap-4 sm:grid-cols-2">
                        <DateField label="ตั้งแต่วันที่" min={today} name="from" required />
                        <DateField hint="เว้นว่างถ้าไม่ว่างวันเดียว" label="ถึงวันที่" min={today} name="to" />
                      </div>
                      <label className="block">
                        <span className={fieldLabel}>เหตุผล (ไม่บังคับ)</span>
                        <input className={fieldInputClass("md")} maxLength={500} name="reason" placeholder="เช่น ไปต่างจังหวัด" />
                        <span className={fieldHint}>เจ้าหน้าที่เห็นเหตุผลนี้ ถ้าวันนั้นมีคาบอยู่แล้ว เจ้าหน้าที่จะได้รับแจ้งเพื่อหาผู้สอนแทน</span>
                      </label>
                      <SubmitButton className={`${buttonClass("primary", "md")} w-full sm:w-fit`} pendingText="กำลังบันทึก...">
                        บันทึกวันที่ไม่ว่าง
                      </SubmitButton>
                    </form>
                  </details>
                ) : null}
              </div>
            </MemberSection>

            {requestsAvailable && (shownRequests.length || schedule.today.length || schedule.later.length) ? (
              <MemberSection
                className="scroll-mt-4"
                description={pendingBySlot.size ? `รออนุมัติ ${pendingBySlot.size} รายการ` : undefined}
                icon={UserRoundX}
                id="requests"
                title="คำขอลา / สลับรอบ"
              >
                {shownRequests.length ? (
                  <ul className="grid gap-3">
                    {shownRequests.map((row) => (
                      <li className="rounded-xl border border-line bg-white p-4" key={row.id}>
                        <CoachRequestItem demo={portal.isBypass || Boolean(viewingOther)} from="list" names={coachNames} row={row} showSlot />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-base text-ink-muted">ยังไม่มีคำขอ ถ้าสอนรอบไหนไม่ได้ กด &quot;ขอลา / ขอสลับ&quot; ใต้รอบนั้น ส่วนคาบโครงการ กดที่คาบในปฏิทินสอน</p>
                )}
              </MemberSection>
            ) : null}

            <MemberSection icon={CoachIcon} id="hours" title="ชั่วโมงสอน">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-canvas p-4">
                  <dt className="text-sm font-medium text-ink-muted">{formatMonthLabel(month)}</dt>
                  <dd className="text-kpi font-semibold tabular-nums text-ink">
                    {formatHours(thisMonth.hours)}
                    <span className="ml-1 text-base font-medium text-ink-muted">ชม.</span>
                  </dd>
                  <dd className="text-sm text-ink-muted">
                    {thisMonth.rounds} รอบ · สอนแล้ว {thisMonth.taught} รอบ ({formatHours(thisMonth.taughtHours)} ชม.) · ยังไม่ถึง {thisMonth.planned} รอบ
                  </dd>
                  {rate !== null ? <dd className="mt-1 text-base font-semibold tabular-nums text-ink">ค่าสอนที่สอนแล้ว {formatBaht(teachingPay(thisMonth.taughtHours, rate))}</dd> : null}
                </div>
                <div className="rounded-lg bg-canvas p-4">
                  <dt className="text-sm font-medium text-ink-muted">{formatMonthLabel(lastMonth)}</dt>
                  <dd className="text-kpi font-semibold tabular-nums text-ink">
                    {formatHours(previous.hours)}
                    <span className="ml-1 text-base font-medium text-ink-muted">ชม.</span>
                  </dd>
                  <dd className="text-sm text-ink-muted">{previous.rounds} รอบ</dd>
                  {rate !== null ? <dd className="mt-1 text-base font-semibold tabular-nums text-ink">ค่าสอน {formatBaht(teachingPay(previous.taughtHours, rate))}</dd> : null}
                </div>
              </dl>
              <p className="mt-3 text-sm text-ink-subtle">
                นับคาบโครงการและรอบเรียนของชมรมรวมกัน ไม่นับที่ยกเลิก
                {rate !== null ? ` · ค่าสอน ${formatBaht(rate)} ต่อชั่วโมง คิดเฉพาะคาบที่สอนแล้ว` : ""}
              </p>
              {payRuns.length ? (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold text-ink">ค่าสอนที่ชมรมอนุมัติแล้ว</h3>
                  <ul className="mt-2 grid gap-2" aria-label="ค่าสอนที่ชมรมอนุมัติแล้ว">
                    {payRuns.map((run) => (
                      <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg border border-line px-3 py-2 text-sm" data-pay-run={run.month} key={run.month}>
                        <span className="text-ink">
                          {formatMonthLabel(`${run.month}-01`)} · {formatHours(run.hours)} ชม.
                        </span>
                        <span className="font-semibold tabular-nums text-ink">
                          {formatBaht(run.amount)}{" "}
                          <span className={run.paidOn ? "font-medium text-success" : "font-medium text-ink-muted"}>
                            {run.paidOn ? `จ่ายแล้ว ${formatThaiDateShort(run.paidOn)}` : "รอจ่าย"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </MemberSection>
          </>
        ) : null}
      </div>
    </main>
  );
}
