// "ประวัติการสมัคร": everything one person signed up for in one list, newest first. The member page and
// the staff member page hand over what they have read and get the same rows, with their own links.

import { formatThaiDateShort } from "../display";
import { selectionLabels } from "../entries/labels";
import { progressText } from "../hh69/learner-summary";
import { eventTypeLabels } from "../labels";
import { isInactiveStatus, isUpcomingStatus, lessonEnrollmentStatusLabels } from "../lessons/labels";
import type { LessonEnrollmentStatus } from "../lessons/types";
import { type StatusTone, statusTone } from "../status";
import { type MyEvent, checkedScore, eventState, myEventLink, rankLabel, refundNote } from "./my-events";

export type SignupRow = {
  /** ISO time the list is sorted by. */
  at: string;
  detail: string | null;
  group: "event" | "lesson";
  id: string;
  kind: string;
  link: { href: string; label: string } | null;
  /** Why staff sent it back or turned it down, and money that comes back. */
  note: string | null;
  /** What came of it: selection, rank, score, classes attended. */
  outcome: string | null;
  signedUp: string;
  state: { label: string; tone: StatusTone };
  title: string;
};

/** A course with its own sign-up link, which people may have joined before they were members. */
export type HistoryProject = {
  absent: number;
  came: number;
  /** The application was cancelled: it stays in the list, without figures. */
  cancelled?: boolean;
  /** For the staff link. */
  cohortId?: string;
  finished: boolean;
  id: string;
  required: number;
  /** Null for members: they cannot read it, and see when the classes start instead. */
  signedUpAt: string | null;
  /** Null for staff, who have the day of the application. */
  startsAt: string | null;
  title: string;
};

/** One booked class of the club's own lessons. */
export type HistoryBooking = { bookedAt: string | null; course: string; date: string; status: string };

/** A row of lesson_enrollment_balances. */
export type HistoryPackage = {
  created_at: string;
  credits_total: number;
  credits_used: number;
  enrollment_id: string;
  expires_at: string | null;
  package_name: string;
  status: LessonEnrollmentStatus;
};

type Reader = {
  /** "?bypass=…" in the preview, else empty. */
  query: string;
  staff: boolean;
  /** Bangkok date. */
  today: string;
};

const line = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ") || null;

function eventRow(event: MyEvent, { query, staff }: Reader): SignupRow {
  const score = checkedScore(event);
  const mine = myEventLink(event);
  return {
    at: event.signedUpAt,
    detail: line(formatThaiDateShort(event.date), event.venue, event.division && `ประเภท${event.division}`),
    group: "event",
    id: event.id,
    kind: eventTypeLabels[event.type ?? ""] ?? "กิจกรรม",
    link: staff ? { href: `/admin/events/${event.eventId}${query}`, label: "ไปหน้ากิจกรรม" } : { ...mine, href: mine.href + query },
    note: line(event.reason && `เหตุผล: ${event.reason}`, refundNote(event)),
    outcome: line(
      event.selection && selectionLabels[event.selection],
      score?.rank ? `${rankLabel(event)} ${score.rank}` : null,
      score?.gross ? `สกอร์ ${score.gross}` : null,
    ),
    signedUp: `สมัคร ${formatThaiDateShort(event.signedUpAt)}`,
    state: eventState(event),
    title: event.name,
  };
}

function projectRow(project: HistoryProject, { query, staff }: Reader): SignupRow {
  const started = project.came + project.absent > 0;
  return {
    at: project.signedUpAt ?? project.startsAt ?? "",
    detail: null,
    group: "lesson",
    id: project.id,
    kind: "โครงการเรียน",
    link: !staff ? { href: "#project-lessons", label: "ดูคาบเรียน" } : project.cohortId ? { href: `/admin/enroll/${project.cohortId}${query}`, label: "ไปหน้าโครงการ" } : null,
    note: null,
    outcome: project.cancelled ? null : line(progressText(project), project.absent > 0 && `ขาด ${project.absent} คาบ`),
    signedUp: project.signedUpAt ? `สมัคร ${formatThaiDateShort(project.signedUpAt)}` : project.startsAt ? `เริ่มเรียน ${formatThaiDateShort(project.startsAt)}` : "",
    state: project.cancelled
      ? { label: "ยกเลิก", tone: "neutral" }
      : project.finished
        ? { label: "เรียนจบแล้ว", tone: "success" }
        : started
          ? { label: "กำลังเรียน", tone: "info" }
          : { label: "รอเริ่มเรียน", tone: "neutral" },
    title: project.title,
  };
}

/** One row per course, not per class: the classes themselves are on the lesson pages. */
function courseRows(bookings: readonly HistoryBooking[], { query, staff, today }: Reader): SignupRow[] {
  const courses = new Map<string, HistoryBooking[]>();
  for (const booking of bookings) {
    if (isInactiveStatus(booking.status)) continue;
    const course = courses.get(booking.course);
    if (course) course.push(booking);
    else courses.set(booking.course, [booking]);
  }
  return [...courses].map(([title, classes]) => {
    const came = classes.filter((item) => item.status === "attended").length;
    const missed = classes.filter((item) => item.status === "no_show").length;
    const booked = classes.filter((item) => isUpcomingStatus(item.status) && item.date >= today).length;
    const first = classes.map((item) => item.bookedAt ?? item.date).sort()[0];
    return {
      at: first,
      detail: null,
      group: "lesson",
      id: `course-${title}`,
      kind: "คอร์สเรียน",
      link: staff ? { href: "#lessons", label: "ดูรอบเรียน" } : { href: `/member/lessons${query}#${booked ? "my-bookings" : "history"}`, label: "ดูรอบเรียน" },
      note: null,
      outcome: line(came > 0 && `เรียนแล้ว ${came} ครั้ง`, missed > 0 && `ขาด ${missed} ครั้ง`, booked > 0 && `จองไว้ ${booked} รอบ`),
      signedUp: `สมัคร ${formatThaiDateShort(first)}`,
      state: booked ? { label: "กำลังเรียน", tone: "info" } : came ? { label: "เรียนแล้ว", tone: "success" } : { label: "ผ่านไปแล้ว", tone: "neutral" },
      title,
    };
  });
}

function packageRow(item: HistoryPackage, { query, staff }: Reader): SignupRow {
  const usable = item.status === "active" || item.status === "expired";
  const usedUp = item.status === "active" && item.credits_used >= item.credits_total;
  return {
    at: item.created_at,
    detail: item.expires_at && `ใช้ได้ถึง ${formatThaiDateShort(item.expires_at)}`,
    group: "lesson",
    id: item.enrollment_id,
    kind: "แพ็กเกจเรียน",
    link: staff ? { href: "#lessons", label: "ดูรอบเรียน" } : { href: `/member/lessons${query}#credits`, label: "ดูเครดิตเรียน" },
    note: null,
    outcome: usable ? `ใช้แล้ว ${item.credits_used} จาก ${item.credits_total} ครั้ง` : null,
    signedUp: `สมัคร ${formatThaiDateShort(item.created_at)}`,
    state: usedUp ? { label: "ใช้ครบแล้ว", tone: "neutral" } : { label: lessonEnrollmentStatusLabels[item.status] ?? item.status, tone: statusTone("enrollment", item.status) },
    title: item.package_name,
  };
}

export function signupHistory({
  bookings,
  events,
  packages,
  projects,
  query = "",
  staff = false,
  today,
}: {
  bookings: readonly HistoryBooking[];
  events: readonly MyEvent[];
  packages: readonly HistoryPackage[];
  projects: readonly HistoryProject[];
  query?: string;
  staff?: boolean;
  today: string;
}): SignupRow[] {
  const reader = { query, staff, today };
  const rows = [
    ...events.map((event) => eventRow(event, reader)),
    ...projects.map((project) => projectRow(project, reader)),
    ...courseRows(bookings, reader),
    ...packages.map((item) => packageRow(item, reader)),
  ];
  // The sources write their times differently ("Z", "+00:00", a bare date), so compare instants.
  const time = (row: SignupRow) => Date.parse(row.at) || 0;
  return rows.sort((a, b) => time(b) - time(a));
}
