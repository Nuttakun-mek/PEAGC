import Link from "next/link";
import { CalendarOff, ChevronDown, ClipboardCheck, KeyRound, ShieldAlert, UserRoundX } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { type AdminArea, canAccessArea } from "@/lib/auth/roles";
import { formatThaiDateShort, formatThaiDateWithWeekday, formatThaiTime } from "@/lib/display";
import { type ProjectClassFigures, type ProjectOverview, classChecked, classDate, classPeople, classTime, projectOverview } from "@/lib/hh69/project-figures";
import { loadProjectFigures } from "@/lib/hh69/project-figures-load";
import { appIcons } from "@/lib/icons";
import { lessonsAdminHref } from "@/lib/lessons/admin";
import { addDays, bangkokDate, getBookingPhase } from "@/lib/lessons/booking";
import { awayConflictSummary } from "@/lib/lessons/coach-away";
import { loadAwayConflicts } from "@/lib/lessons/coach-away-load";
import { loadCoachRequests } from "@/lib/lessons/coach-request-load";
import { adminCoachQueue } from "@/lib/lessons/coach-requests";
import { defaultModuleState, moduleCatalog } from "@/lib/modules";
import { getClubModules } from "@/lib/modules-server";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type AdminPageProps = {
  searchParams: Promise<{ bypass?: string }>;
};

type UpcomingItem = {
  /** a project class with everyone ticked off */
  checked?: boolean;
  date: string;
  detail: string;
  fill?: { booked: number; capacity: number };
  href: string;
  id: string;
  kind: "event" | "lesson";
  /** a class of a lesson project */
  project?: boolean;
  time: string | null;
  title: string;
};

type Overview = {
  awaitingPayment: number;
  /** classes and rounds still to come on days their instructor said they are away */
  awayClashes: ReturnType<typeof awayConflictSummary>;
  awaitingSlipReview: number;
  bookingPhase: ReturnType<typeof getBookingPhase>;
  /** instructors' requests waiting for a decision */
  coachRequests: number;
  /** entries of competitions waiting for the check; `event` when they are all of one competition */
  entriesToCheck: { count: number; event: string | null };
  events: number;
  lessonBookings: number;
  members: number;
  /** rounds and classes whose instructor is on leave with nobody named */
  needsCoach: number;
  passwordRequests: number;
  pendingMembers: number;
  /** null = the club has no project classes around now */
  project: Omit<ProjectOverview, "unchecked"> & { unchecked: number; uncheckedFrom: string | null } | null;
  /** the next competition whose sign-up has closed and whose groups are not published yet */
  toPair: { id: string; name: string } | null;
  upcoming: UpcomingItem[];
  upcomingOpenSlots: number;
};

const sampleOverview: Overview = {
  awaitingPayment: 3,
  awayClashes: null,
  awaitingSlipReview: 2,
  bookingPhase: "open",
  coachRequests: 1,
  entriesToCheck: { count: 0, event: null },
  events: 3,
  lessonBookings: 8,
  members: 24,
  needsCoach: 0,
  passwordRequests: 1,
  pendingMembers: 1,
  project: { absent: 3, openAbsent: 2, seatsAhead: 40, today: { checked: 2, classes: 5, people: 9 }, unchecked: 1, uncheckedFrom: addDays(bangkokDate(), -1) },
  toPair: null,
  upcoming: [
    { date: addDays(bangkokDate(), 2), detail: "สนามฝึกซ้อม เอ", fill: { booked: 4, capacity: 6 }, href: "/admin/lessons?bypass=admin", id: "s1", kind: "lesson", time: "17:00", title: "พื้นฐานกอล์ฟ" },
    { date: addDays(bangkokDate(), 5), detail: "สนามกอล์ฟรอยัล", fill: { booked: 58, capacity: 72 }, href: "/admin/events?bypass=admin", id: "e1", kind: "event", time: "11:30", title: "ออกรอบประจำเดือน" },
  ],
  upcomingOpenSlots: 6,
};

const projectItem = (row: ProjectClassFigures): UpcomingItem => ({
  checked: classChecked(row),
  date: classDate(row.starts_at),
  detail: row.coach_name?.trim() || "ยังไม่ระบุผู้สอน",
  fill: { booked: classPeople(row), capacity: row.capacity },
  href: lessonsAdminHref({ date: classDate(row.starts_at), extra: { class: row.id } }),
  id: `class-${row.id}`,
  kind: "lesson",
  project: true,
  time: classTime(row.starts_at),
  title: row.title,
});

function firstRelated<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/**
 * Card numbers use the same scope as the pages they link to (this club, rows not archived), so the
 * dashboard can no longer say "6" while the page behind it lists nothing.
 */
async function getOverview(clubId: string): Promise<Overview> {
  const supabase = await createClient();
  const head = { count: "exact", head: true } as const;
  const today = bangkokDate();
  const weekEnd = addDays(today, 7);
  const now = Date.now();
  const [members, events, slips, bookings, pendingMembers, awaitingPayment, openSlots, settings, weekEvents, weekSlots, passwordRequests, projects, coachRequests, waitingEntries, closedSignUps] = await Promise.all([
    supabase.from("members").select("id", head).eq("club_id", clubId).is("archived_at", null),
    supabase.from("events").select("id", head).eq("club_id", clubId).is("archived_at", null).gte("event_date", today),
    supabase.from("payment_records").select("id", head).eq("club_id", clubId).in("status", ["pending", "review"]).not("slip_file_id", "is", null),
    supabase.from("lesson_bookings").select("id, lesson_slots!inner(lesson_date)", head).eq("club_id", clubId).eq("status", "booked").gte("lesson_slots.lesson_date", today),
    supabase.from("members").select("id", head).eq("club_id", clubId).eq("status", "pending_verification").is("archived_at", null),
    supabase.from("event_registrations").select("id", head).eq("club_id", clubId).eq("status", "pending_payment"),
    supabase.from("lesson_slots").select("id", head).eq("club_id", clubId).eq("status", "open").is("archived_at", null).gte("lesson_date", today),
    supabase.from("lesson_booking_settings").select("booking_open_at, booking_close_at").eq("club_id", clubId).maybeSingle(),
    supabase
      .from("events")
      .select("id, name, event_date, tee_off_time, venue, status")
      .eq("club_id", clubId)
      .is("archived_at", null)
      .not("status", "in", "(cancelled,draft)")
      .gte("event_date", today)
      .lte("event_date", weekEnd)
      .order("event_date")
      .limit(20),
    supabase
      .from("lesson_slots")
      .select("id, title, lesson_date, start_time, venue, capacity, booked_count, lesson_programs(name)")
      .eq("club_id", clubId)
      .is("archived_at", null)
      .in("status", ["open", "closed"])
      .gte("lesson_date", today)
      .lte("lesson_date", weekEnd)
      .order("lesson_date")
      .order("start_time")
      .limit(40),
    supabase.from("password_reset_requests").select("id", head).eq("club_id", clubId).eq("status", "pending"),
    // Back far enough to catch classes nobody ticked off, ahead far enough for the whole project.
    loadProjectFigures(supabase, clubId, `${addDays(today, -60)}T00:00:00+07:00`, `${addDays(today, 400)}T00:00:00+07:00`),
    loadCoachRequests(supabase, clubId, today),
    supabase
      .from("event_entries")
      .select("event_id, event_registrations!inner(status)")
      .eq("club_id", clubId)
      .eq("review_status", "waiting")
      .in("event_registrations.status", ["pending_review", "waitlist"]),
    supabase
      .from("events")
      .select("id, name")
      .eq("club_id", clubId)
      .is("archived_at", null)
      .neq("entry_mode", "member")
      .in("status", ["open", "closed"])
      .gte("event_date", today)
      .lt("entry_close_at", new Date(now).toISOString())
      .is("pairing_published_at", null)
      .order("event_date")
      .limit(1),
  ]);
  const awayClashes = awayConflictSummary(await loadAwayConflicts(supabase, clubId));

  const count = (result: { count: number | null; error: { code?: string; message?: string } | null }, label: string) => {
    if (result.error) logDbError(`admin.dashboard ${label}`, result.error);
    return result.count ?? 0;
  };
  if (weekEvents.error) logDbError("admin.dashboard week events", weekEvents.error);
  if (weekSlots.error) logDbError("admin.dashboard week slots", weekSlots.error);
  if (projects.error) logDbError("admin.dashboard project classes", projects.error);
  if (waitingEntries.error) logDbError("admin.dashboard entries", waitingEntries.error);
  if (closedSignUps.error) logDbError("admin.dashboard closed sign-ups", closedSignUps.error);
  const entryEvents = new Set((waitingEntries.data ?? []).map((entry) => entry.event_id as string));
  const queue = adminCoachQueue(coachRequests.requests, now);
  const { unchecked, ...project } = projectOverview(projects.data, now);

  const upcoming: UpcomingItem[] = [
    ...(weekEvents.data ?? []).map((event) => ({
      date: event.event_date as string,
      detail: (event.venue as string | null)?.trim() || "รอแจ้งสนาม",
      href: `/admin/events/${event.id}`,
      id: `event-${event.id}`,
      kind: "event" as const,
      time: (event.tee_off_time as string | null) ?? null,
      title: event.name as string,
    })),
    ...(weekSlots.data ?? []).map((slot) => {
      const program = firstRelated(slot.lesson_programs as { name: string } | { name: string }[] | null);
      return {
        date: slot.lesson_date as string,
        detail: (slot.venue as string | null)?.trim() || "รอแจ้งสถานที่",
        fill: { booked: Number(slot.booked_count ?? 0), capacity: Number(slot.capacity ?? 0) },
        href: "/admin/lessons",
        id: `slot-${slot.id}`,
        kind: "lesson" as const,
        time: (slot.start_time as string | null) ?? null,
        title: program?.name ? `${program.name} · ${slot.title}` : (slot.title as string),
      };
    }),
    ...projects.data
      .filter((row) => row.status !== "cancelled" && classPeople(row) > 0 && classDate(row.starts_at) >= today && classDate(row.starts_at) <= weekEnd)
      .map(projectItem),
  ].sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`));

  return {
    awaitingPayment: count(awaitingPayment, "awaiting payment"),
    awayClashes,
    awaitingSlipReview: count(slips, "slips"),
    bookingPhase: getBookingPhase(settings.data),
    coachRequests: queue.pending.length,
    entriesToCheck: { count: waitingEntries.data?.length ?? 0, event: entryEvents.size === 1 ? [...entryEvents][0] : null },
    events: count(events, "events"),
    lessonBookings: count(bookings, "lesson bookings") + project.seatsAhead,
    members: count(members, "members"),
    needsCoach: queue.needsCoach.length,
    passwordRequests: count(passwordRequests, "password requests"),
    pendingMembers: count(pendingMembers, "pending members"),
    project: projects.data.some((row) => classPeople(row) > 0) ? { ...project, unchecked: unchecked.length, uncheckedFrom: unchecked[0] ? classDate(unchecked[0].starts_at) : null } : null,
    toPair: closedSignUps.data?.[0] ?? null,
    upcoming,
    upcomingOpenSlots: count(openSlots, "open slots"),
  };
}

function UpcomingRow({ item }: { item: UpcomingItem }) {
  const Icon = item.kind === "event" ? appIcons.events : appIcons.lessons;
  const full = item.fill && item.fill.capacity > 0 && item.fill.booked >= item.fill.capacity;
  return (
    <li>
      <Link className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 transition hover:bg-brand-50" href={item.href}>
        <span className="w-16 shrink-0 text-sm tabular-nums text-ink-muted">{item.time ? formatThaiTime(item.time) : "—"}</span>
        <Icon className="size-4 shrink-0 text-ink-subtle" aria-label={item.kind === "event" ? "กิจกรรม" : "รอบเรียน"} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{item.title}</span>
        <span className="hidden text-sm text-ink-subtle md:inline">{item.detail}</span>
        {item.checked ? <StatusBadge tone="success">เช็กชื่อแล้ว</StatusBadge> : null}
        {item.fill ? (
          <StatusBadge tone={full ? "warning" : "neutral"}>
            <span className="tabular-nums">{item.fill.booked}/{item.fill.capacity}</span> ที่นั่ง
          </StatusBadge>
        ) : null}
      </Link>
    </li>
  );
}

export default async function AdminPage({ searchParams }: AdminPageProps) {
  const params = await searchParams;
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: "/admin",
    requiredRole: "admin",
    searchParams: params,
  });
  await requireAdminArea("dashboard", access);
  const [overview, moduleState] = await Promise.all([
    access.isBypass || !access.clubId ? sampleOverview : getOverview(access.clubId),
    access.isBypass ? defaultModuleState : createClient().then((supabase) => getClubModules(supabase, access.clubId)),
  ]);
  // Cards and lists only link to pages this person's roles may open (e.g. finance sees slips, not members).
  const roleKeys = access.isBypass ? null : await getSessionRoleKeys(access.clubId);
  const allowed = (area: AdminArea) => !roleKeys || canAccessArea(roleKeys, area);
  const suffix = access.isBypass ? "?bypass=admin" : "";
  const join = (path: string, query: string) => `${path}?${query}${access.isBypass ? "&bypass=admin" : ""}`;

  const todo = [
    allowed("members") && overview.passwordRequests > 0 && {
      detail: "สมาชิกเข้าระบบไม่ได้ ตั้งรหัสผ่านชั่วคราวแล้วโทรแจ้งกลับ",
      href: `/admin/members${suffix}#password-requests`,
      icon: KeyRound,
      title: `แจ้งลืมรหัสผ่าน ${overview.passwordRequests} คน`,
      tone: "danger",
    },
    allowed("lessons") && overview.coachRequests + overview.needsCoach > 0 && {
      detail: overview.coachRequests ? "ผู้สอนขอลาหรือให้คนอื่นสอนแทน รออนุมัติและเลือกผู้สอนแทน" : "ผู้สอนลาแล้ว ยังไม่ได้เลือกคนสอนแทน",
      href: lessonsAdminHref({ bypass: access.isBypass, hash: "coach-requests" }),
      icon: UserRoundX,
      title: overview.coachRequests ? `คำขอจากผู้สอน ${overview.coachRequests} รายการ` : `ต้องหาผู้สอนแทน ${overview.needsCoach} คาบ`,
      tone: "danger",
    },
    allowed("lessons") && overview.awayClashes && {
      detail: `${overview.awayClashes.coaches.join(", ")} แจ้งว่าไม่ว่าง เริ่มที่ ${formatThaiDateShort(classDate(overview.awayClashes.first.starts_at))} เลือกผู้สอนแทนหรือยกเลิกคาบ`,
      href:
        overview.awayClashes.first.kind === "class"
          ? lessonsAdminHref({ bypass: access.isBypass, date: classDate(overview.awayClashes.first.starts_at), extra: { class: overview.awayClashes.first.item_id } })
          : lessonsAdminHref({ bypass: access.isBypass, date: classDate(overview.awayClashes.first.starts_at), slot: overview.awayClashes.first.item_id }),
      icon: CalendarOff,
      title: `ผู้สอนไม่ว่างแต่มีคาบ ${overview.awayClashes.count} คาบ`,
      tone: "danger",
    },
    allowed("lessons") && overview.project && overview.project.unchecked > 0 && overview.project.uncheckedFrom && {
      detail: `คาบที่เรียนจบแล้วแต่ยังเช็กชื่อไม่ครบ เริ่มที่ ${formatThaiDateShort(overview.project.uncheckedFrom)}`,
      href: lessonsAdminHref({ bypass: access.isBypass, date: overview.project.uncheckedFrom, tab: "today" }),
      icon: ClipboardCheck,
      title: `คาบยังไม่เช็กชื่อ ${overview.project.unchecked} คาบ`,
      tone: "warning",
    },
    allowed("events") && overview.entriesToCheck.count > 0 && {
      detail: "ตรวจเลขสมาชิกสมาคมและสลิป แล้วอนุมัติ",
      href: overview.entriesToCheck.event ? `/admin/events/${overview.entriesToCheck.event}/entries` : "/admin/events",
      icon: appIcons.events,
      title: `ใบสมัครแข่งขันรอตรวจ ${overview.entriesToCheck.count} ใบ`,
      tone: "warning",
    },
    allowed("events") && overview.toPair && {
      detail: `${overview.toPair.name} ปิดรับสมัครแล้ว จัดก๊วนและเวลาออกรอบ แล้วประกาศให้ผู้เล่นทราบ`,
      href: `/admin/events/${overview.toPair.id}/pairing`,
      icon: appIcons.pairing,
      title: "ถึงเวลาจัดก๊วน",
      tone: "warning",
    },
    allowed("payments") && overview.awaitingSlipReview > 0 && {
      detail: "สมาชิกแนบสลิปแล้ว รอตรวจยอดและอนุมัติ",
      href: join("/admin/payments", "stage=awaiting_review"),
      icon: appIcons.payments,
      title: `สลิปรอตรวจ ${overview.awaitingSlipReview} รายการ`,
      tone: "warning",
    },
    allowed("members") && overview.pendingMembers > 0 && {
      detail: "ข้อมูลไม่ตรงฐานสมาชิกสมาคม ต้องตรวจและอนุมัติเอง",
      href: join("/admin/members", "filter=pending_verification"),
      icon: appIcons.coach,
      title: `สมาชิกรออนุมัติ ${overview.pendingMembers} คน`,
      tone: "warning",
    },
    allowed("lessons") && overview.upcomingOpenSlots > 0 && overview.bookingPhase !== "open" && {
      detail:
        overview.bookingPhase === "before"
          ? "ตั้งเวลาเปิดจองไว้ล่วงหน้า สมาชิกยังจองไม่ได้จนถึงเวลานั้น"
          : overview.bookingPhase === "after"
            ? "ช่วงเปิดจองหมดแล้ว สมาชิกจองรอบเรียนไม่ได้"
            : "ยังไม่ได้ตั้งช่วงเปิดจอง สมาชิกเห็นรอบเรียนเป็น \"ยังไม่เปิด\"",
      href: join("/admin/lessons", "tab=settings") + "#booking-window",
      icon: appIcons.lessons,
      title: `รอบเรียน ${overview.upcomingOpenSlots} รอบ ยังจองไม่ได้`,
      tone: "danger",
    },
  ].filter(Boolean) as Array<{ detail: string; href: string; icon: (typeof appIcons)[keyof typeof appIcons]; title: string; tone: "danger" | "warning" }>;

  const stats = [
    { area: "members", href: `/admin/members${suffix}`, icon: appIcons.members, label: "สมาชิก", unit: "คน", value: overview.members },
    { area: "events", href: `/admin/events${suffix}`, icon: appIcons.events, label: "กิจกรรมที่จะถึง", unit: "กิจกรรม", value: overview.events },
    { area: "lessons", href: `/admin/lessons${suffix}`, icon: appIcons.lessons, label: "ที่นั่งเรียนที่จองแล้ว", unit: "ที่นั่ง", value: overview.lessonBookings },
    { area: "payments", href: join("/admin/payments", "stage=awaiting_payment"), icon: appIcons.payments, label: "ผู้สมัครที่ยังไม่ชำระ", unit: "ราย", value: overview.awaitingPayment },
  ].filter((stat) => allowed(stat.area as AdminArea));

  const today = bangkokDate();
  const summary = [
    `วันนี้ ${formatThaiDateWithWeekday(today)}`,
    `สมาชิกรออนุมัติ ${overview.pendingMembers.toLocaleString("th-TH")}`,
    `สลิปรอตรวจ ${overview.awaitingSlipReview.toLocaleString("th-TH")}`,
  ].join(" · ");

  const upcomingItems = overview.upcoming.filter((item) => allowed(item.kind === "event" ? "events" : "lessons"));
  // A day with many project classes shows them as one line, to be opened.
  const upcomingByDate = [...new Set(upcomingItems.map((item) => item.date))].map((date) => {
    const items = upcomingItems.filter((item) => item.date === date);
    const classes = items.filter((item) => item.project);
    return {
      date,
      folded: classes.length > 3 ? { checked: classes.filter((item) => item.checked).length, classes: classes.length, people: classes.reduce((sum, item) => sum + (item.fill?.booked ?? 0), 0) } : null,
      items,
    };
  });

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-6xl">
        <PageHeader description={summary} title="ภาพรวมวันนี้" />

        {access.isBypass ? (
          <div className="mt-5 flex items-start gap-3 rounded-lg border border-warning/20 bg-warning-bg px-4 py-3 text-sm text-warning">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>โหมดทดลอง: ตัวเลขในหน้านี้เป็นข้อมูลตัวอย่าง ต้องปิดโหมดนี้ก่อนเปิดใช้งานจริง</span>
          </div>
        ) : null}

        <section aria-labelledby="todo-title" className="mt-6 rounded-xl border border-line bg-white p-5 shadow-card">
          <h2 className="text-h2 font-semibold text-ink" id="todo-title">งานที่ต้องทำ</h2>
          {todo.length ? (
            <ul className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {todo.map((item) => (
                <li key={item.title}>
                  <Link
                    className={`flex h-full items-start gap-3 rounded-lg border p-4 transition hover:shadow-md ${item.tone === "danger" ? "border-danger/20 bg-danger-bg" : "border-warning/20 bg-warning-bg"}`}
                    href={item.href}
                  >
                    <item.icon className={`mt-0.5 size-5 shrink-0 ${item.tone === "danger" ? "text-danger" : "text-warning"}`} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">{item.title}</span>
                      <span className="mt-0.5 block text-sm text-ink-muted">{item.detail}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 flex items-center gap-2 text-sm text-success">
              <span className="size-2 rounded-full bg-success" aria-hidden="true" />
              ไม่มีงานค้าง
            </p>
          )}
        </section>

        <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {stats.map((item) => (
            <Link
              className="rounded-xl border border-line bg-white p-4 shadow-card transition hover:border-brand-600/40 hover:shadow-md sm:p-5"
              href={item.href}
              key={item.label}
            >
              <p className="flex items-center gap-2 text-sm font-medium text-ink-muted">
                <item.icon className="size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                {item.label}
              </p>
              <p className="mt-2 text-kpi font-semibold tabular-nums text-ink">
                {item.value.toLocaleString("th-TH")}
                <span className="ml-1.5 text-sm font-medium text-ink-subtle">{item.unit}</span>
              </p>
            </Link>
          ))}
        </div>

        {overview.project && allowed("lessons") ? (
          <section aria-labelledby="project-title" className="mt-5 rounded-xl border border-line bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-h2 font-semibold text-ink" id="project-title">คาบโครงการ</h2>
              <Link className="text-sm font-semibold text-brand-600 hover:underline" href={lessonsAdminHref({ bypass: access.isBypass, tab: "today" })}>
                ดูคาบวันนี้
              </Link>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              {[
                { label: "คาบวันนี้", note: `ผู้เรียน ${overview.project.today.people} คน`, value: overview.project.today.classes },
                { label: "เช็กชื่อครบแล้ว", note: `จาก ${overview.project.today.classes} คาบวันนี้`, value: overview.project.today.checked },
                { label: "ขาดเรียน 7 วัน", note: overview.project.absent ? "นับเป็นคน-ครั้ง" : "ไม่มีคนขาด", value: overview.project.absent },
                { label: "ยังไม่ได้ชดเชย", note: "จากที่ขาดใน 7 วัน", value: overview.project.openAbsent },
              ].map((item) => (
                <div className="flex flex-col" key={item.label}>
                  <dt className="text-sm text-ink-muted">{item.label}</dt>
                  <dd className="text-h2 font-semibold tabular-nums text-ink">{item.value.toLocaleString("th-TH")}</dd>
                  <dd className="text-sm text-ink-subtle">{item.note}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <section aria-labelledby="week-title" className="mt-5 rounded-xl border border-line bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-h2 font-semibold text-ink" id="week-title">7 วันข้างหน้า</h2>
            <p className="text-sm text-ink-subtle">รอบเรียนและกิจกรรม {upcomingItems.length.toLocaleString("th-TH")} รายการ</p>
          </div>
          {upcomingByDate.length ? (
            <ol className="mt-3 divide-y divide-line">
              {upcomingByDate.map((day) => (
                <li className="grid gap-2 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]" key={day.date}>
                  <p className="text-sm font-semibold text-ink">{day.date === today ? "วันนี้" : formatThaiDateShort(day.date)}</p>
                  <ul className="grid gap-1.5">
                    {day.items.filter((item) => !day.folded || !item.project).map((item) => (
                      <UpcomingRow item={item} key={item.id} />
                    ))}
                    {day.folded ? (
                      <li>
                        <details className="group/day">
                          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 text-sm font-medium text-ink transition hover:bg-brand-50 [&::-webkit-details-marker]:hidden">
                            คาบโครงการ {day.folded.classes} คาบ
                            <span className="text-ink-muted">ผู้เรียน {day.folded.people} คน</span>
                            {day.folded.checked ? <StatusBadge tone="success">เช็กชื่อแล้ว {day.folded.checked} คาบ</StatusBadge> : null}
                            <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 text-ink-subtle transition group-open/day:rotate-180" />
                          </summary>
                          <ul className="mt-1 grid gap-1.5">
                            {day.items.filter((item) => item.project).map((item) => (
                              <UpcomingRow item={item} key={item.id} />
                            ))}
                          </ul>
                        </details>
                      </li>
                    ) : null}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3">
              <p className="text-sm text-ink-muted">ยังไม่มีรอบเรียนหรือกิจกรรมใน 7 วันนี้</p>
              <Link className="text-sm font-semibold text-brand-600 hover:underline" href={join("/admin/lessons", "tab=create")}>
                สร้างรอบเรียน
              </Link>
            </div>
          )}
        </section>

        <section aria-labelledby="modules-title" className="mt-5 flex flex-col gap-3 rounded-xl border border-line bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-ink" id="modules-title">เมนูที่เปิดให้สมาชิกใช้</h2>
          <div className="flex flex-wrap items-center gap-2">
            {moduleCatalog.map((item) => (
              <StatusBadge key={item.key} kind="module" status={moduleState[item.key] ? "on" : "off"}>
                {item.label}
                <span className="sr-only">{moduleState[item.key] ? " (เปิด)" : " (ปิด)"}</span>
              </StatusBadge>
            ))}
            <Link className="text-sm font-semibold text-brand-600 hover:underline" href={`/admin/settings${suffix}`}>
              ตั้งค่า
            </Link>
          </div>
        </section>
      </section>
    </main>
  );
}
