import { NextResponse, type NextRequest } from "next/server";

import { toCsv } from "@/lib/csv";
import { getStaffClub } from "@/lib/auth/staff";
import { hh69Now, hh69SchemaMissing, isHh69Id } from "@/lib/hh69/admin";
import { hh69LoadApplicantMembers, hh69LoadBookings, hh69LoadCohort, hh69LoadRounds } from "@/lib/hh69/admin-data";
import { hh69AdminSample, hh69SampleCohorts } from "@/lib/hh69/admin-sample";
import { type Hh69ReportKind, type Hh69ReportSession, hh69AttendanceReport, hh69ClassesReport, hh69ReportFilename } from "@/lib/hh69/attendance-report";
import { hh69Session } from "@/lib/hh69/db";
import { hh69LoadCredits } from "@/lib/hh69/sessions";
import { HH69_ADMIN_PATH, type Hh69Booking, type Hh69Cohort, type Hh69Round } from "@/lib/hh69/types";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { logDbError } from "@/lib/supabase/errors";
import { isAuthBypassEnabled } from "@/lib/supabase/env";

/** Same roles as hh69.is_admin(); RLS on hh69 checks again. */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

function text(body: string, status: number) {
  return new NextResponse(body, { headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" }, status });
}

type Input = {
  bookings: Hh69Booking[];
  cohort: Hh69Cohort;
  credits: Map<string, { makeup_granted: number; remaining: number }>;
  memberCodes: Map<string, string | null>;
  rounds: Hh69Round[];
  sessions: Hh69ReportSession[];
};

function csv(kind: Hh69ReportKind, input: Input) {
  const now = hh69Now();
  const table =
    kind === "attendance"
      ? hh69AttendanceReport({ ...input, nowMs: now, sessionCount: input.cohort.session_count })
      : hh69ClassesReport({ nowMs: now, rounds: input.rounds, sessions: input.sessions });
  return new NextResponse(toCsv(table.header, table.rows), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${hh69ReportFilename(input.cohort.slug, kind, now)}"`,
      "Content-Type": "text/csv; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * GET /admin/enroll/report?cohort=<id>&kind=attendance|classes — CSV of one project: "attendance" one row
 * per learner with every class, "classes" one row per class. Staff only; read with the staff session so
 * RLS applies. The rows are never logged.
 */
export async function GET(request: NextRequest) {
  const cohortId = request.nextUrl.searchParams.get("cohort");
  const kind: Hh69ReportKind = request.nextUrl.searchParams.get("kind") === "classes" ? "classes" : "attendance";

  // Bypass preview: the sample project, no database (no classes in it).
  if (isAuthBypassEnabled() && request.nextUrl.searchParams.get("bypass") === "admin") {
    const cohort = hh69SampleCohorts.find((item) => item.id === cohortId) ?? hh69SampleCohorts[0];
    const sample = hh69AdminSample(cohort.id);
    return csv(kind, { bookings: sample.bookings, cohort, credits: new Map(), memberCodes: new Map(), rounds: sample.rounds, sessions: [] });
  }

  const staff = await getStaffClub(HH69_ADMIN_ROLES);
  if (staff.status === "anonymous") {
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(HH69_ADMIN_PATH)}`, request.url));
  }
  if (staff.status === "forbidden") {
    return text("ไม่มีสิทธิ์เข้าถึง", 403);
  }
  if (!isHh69Id(cohortId)) {
    return text("ไม่พบโครงการนี้", 404);
  }

  const db = await hh69Session();
  const cohort = await hh69LoadCohort(db, cohortId);
  // Same projects as the project page: the staff member's club, or none.
  if (cohort.data && staff.clubId && cohort.data.club_id && cohort.data.club_id !== staff.clubId) {
    return text("ไม่พบโครงการนี้", 404);
  }
  const [rounds, bookings, sessions, credits, members] = await Promise.all([
    hh69LoadRounds(db, cohortId),
    kind === "attendance" ? hh69LoadBookings(db, cohortId) : null,
    fetchAllRows<Hh69ReportSession>((from, to) =>
      db
        .from("sessions")
        .select("id, round_id, kind, is_extra, session_index, starts_at, ends_at, coach_name, location, status, cancel_reason, seats(booking_id, status, makeup_granted_at)")
        .eq("cohort_id", cohortId)
        .order("starts_at", { ascending: true })
        .order("id")
        .range(from, to),
    ),
    kind === "attendance" ? hh69LoadCredits(db, cohortId) : null,
    kind === "attendance" ? hh69LoadApplicantMembers(db, cohortId) : null,
  ]);
  const error = cohort.error ?? rounds.error ?? bookings?.error ?? sessions.error ?? credits?.error ?? null;
  if (error) {
    logDbError("hh69.report", error);
    return text(hh69SchemaMissing(error) ? "ฐานข้อมูลรับสมัครเรียนยังไม่พร้อม" : "ดึงข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  }
  if (!cohort.data) {
    return text("ไม่พบโครงการนี้", 404);
  }
  // The member number is extra: without it (read failed) the column is simply empty.
  if (members?.error) logDbError("hh69.report members", members.error);
  const memberCodes = new Map([...(members?.data.values() ?? [])].filter((row) => row.linked).map((row) => [row.booking_id, row.member_code]));

  return csv(kind, {
    bookings: bookings?.data ?? [],
    cohort: cohort.data,
    credits: credits?.data ?? new Map(),
    memberCodes,
    rounds: rounds.data,
    sessions: (sessions.data ?? []).map((row) => ({ ...row, seats: row.seats ?? [] })),
  });
}
