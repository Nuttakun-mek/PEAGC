/**
 * Pure helpers of the application → sessions → member flow (migration 20261221090000), shared by
 * the staff and member pages and unit-tested.
 */

/** hh69.applicant_members row: the club member behind an application, found by employee code. */
export type Hh69ApplicantMember = { booking_id: string; linked: boolean; member_code: string | null; member_id: string; member_status: string };

/** hh69.schedule_status row: one running or coming project and what it still needs. */
export type Hh69ScheduleStatus = { cohort_id: string; learners: number; title: string; unseated: number; without_member: number };

export type Hh69MemberState = { label: string; memberId: string | null; tone: "info" | "neutral" | "success" | "warning" };

/** How an application stands against the member list. */
export function hh69MemberState(member: Hh69ApplicantMember | undefined): Hh69MemberState {
  if (!member) return { label: "ยังไม่สมัครสมาชิก", memberId: null, tone: "neutral" };
  if (member.member_status === "pending_verification") return { label: "รออนุมัติสมาชิก", memberId: member.member_id, tone: "warning" };
  if (member.linked) return { label: member.member_code ? `สมาชิก ${member.member_code}` : "สมาชิก", memberId: member.member_id, tone: "success" };
  return { label: "รอยืนยันการจับคู่", memberId: member.member_id, tone: "warning" };
}

/** Message staff send to learners who are not members yet. */
export function hh69InviteText(projectTitle: string, signUpUrl: string) {
  return `ผู้เรียน${projectTitle.startsWith("โครงการ") ? "" : "โครงการ "}${projectTitle} กรุณาสมัครสมาชิกชมรมที่ ${signUpUrl}\nใช้รหัสพนักงานเดียวกับที่สมัครเรียน เมื่อเจ้าหน้าที่อนุมัติแล้วจะเห็นตารางเรียนของตนเองในหน้าสมาชิก`;
}

const DAY = 86_400_000;

/**
 * Days to move a copied project so its first class falls in the week of `firstDate` or the next one:
 * whole weeks only, so every group keeps its weekdays. Null when a date is missing or unreadable.
 */
export function hh69ShiftDays(currentFirst: string | null, firstDate: string): number | null {
  const from = Date.parse(`${currentFirst ?? ""}T00:00:00Z`);
  const to = Date.parse(`${firstDate}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.ceil((to - from) / DAY / 7) * 7;
}

// ---------- the member's own classes ----------

/** public.my_project_lessons row. */
export type MyProjectLessonRow = {
  booking_id: string;
  coach: string | null;
  ends_at: string | null;
  group_starts_at: string;
  is_extra?: boolean | null;
  kind: string | null;
  location: string | null;
  makeup_granted?: boolean | null;
  /** what the instructor wrote for the learner (from migration 20261222190000) */
  note?: string | null;
  project: string;
  seat_id: string | null;
  seat_status: string | null;
  session_count: number;
  session_index: number | null;
  session_status: string | null;
  starts_at: string | null;
};

export type MyProjectLesson = { coach: string | null; endsAt: string; /** on top of the course */ extra: boolean; id: string; index: number | null; location: string | null; makeup: boolean; /** absent, and staff gave a make-up for it */ makeupGranted: boolean; /** from the instructor */ note: string | null; /** which class of the course it is for them, as staff see it (hh69.class_learners) */ number: number | null; startsAt: string; status: string };

export type MyProject = {
  absent: number;
  attended: number;
  bookingId: string;
  /** every class still held, earliest first */
  lessons: MyProjectLesson[];
  /** classes paid for but not placed in a session yet */
  remaining: number;
  sessionCount: number;
  title: string;
  upcoming: MyProjectLesson[];
};

/** Rows of my_project_lessons → one entry per project, for the member pages. */
export function myProjects(rows: readonly MyProjectLessonRow[], nowMs: number): MyProject[] {
  const projects = new Map<string, MyProject>();
  for (const row of rows) {
    let project = projects.get(row.booking_id);
    if (!project) {
      project = { absent: 0, attended: 0, bookingId: row.booking_id, lessons: [], remaining: row.session_count, sessionCount: row.session_count, title: row.project, upcoming: [] };
      projects.set(row.booking_id, project);
    }
    if (!row.seat_id || !row.starts_at || !row.ends_at) continue;
    const lesson: MyProjectLesson = {
      coach: row.coach,
      endsAt: row.ends_at,
      extra: Boolean(row.is_extra),
      id: row.seat_id,
      index: row.session_index,
      location: row.location,
      makeup: row.kind === "makeup",
      makeupGranted: Boolean(row.makeup_granted),
      note: row.note?.trim() || null,
      number: null,
      startsAt: row.starts_at,
      status: row.seat_status ?? "booked",
    };
    project.lessons.push(lesson);
    // Same rule as hh69.seats_used: extra classes and absences with a make-up use none of the course.
    if (!lesson.extra) {
      if (!lesson.makeupGranted) project.remaining = Math.max(0, project.remaining - 1);
      if (lesson.status === "attended" || lesson.status === "late") project.attended += 1;
      if (lesson.status === "absent") project.absent += 1;
    }
    if (lesson.status === "booked" && row.session_status === "scheduled" && Date.parse(lesson.endsAt) > nowMs) project.upcoming.push(lesson);
  }
  const byStart = (a: MyProjectLesson, b: MyProjectLesson) => a.startsAt.localeCompare(b.startsAt);
  for (const project of projects.values()) {
    project.lessons.sort(byStart);
    let number = 0;
    for (const lesson of project.lessons) if (!lesson.extra && !lesson.makeupGranted) lesson.number = ++number;
    project.upcoming.sort(byStart);
  }
  return [...projects.values()];
}
