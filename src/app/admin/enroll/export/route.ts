import { NextResponse, type NextRequest } from "next/server";

import { getStaffClub } from "@/lib/auth/staff";
import { hh69Now, hh69SchemaMissing, isHh69Id } from "@/lib/hh69/admin";
import { hh69ContentDisposition, hh69ExportFilename, hh69SortBookings } from "@/lib/hh69/admin-export";
import { hh69LoadBookings, hh69LoadCohort, hh69LoadRounds } from "@/lib/hh69/admin-data";
import { hh69AdminSample, hh69SampleCohorts } from "@/lib/hh69/admin-sample";
import { HH69_XLSX_TYPE, hh69BookingsXlsx } from "@/lib/hh69/admin-xlsx";
import { hh69Session } from "@/lib/hh69/db";
import { hh69Schedule } from "@/lib/hh69/series";
import { HH69_ADMIN_PATH } from "@/lib/hh69/types";
import { logDbError } from "@/lib/supabase/errors";
import { isAuthBypassEnabled } from "@/lib/supabase/env";

/** Same roles as hh69.is_admin(); RLS on hh69.bookings checks again. */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

function text(body: string, status: number) {
  return new NextResponse(body, { headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" }, status });
}

function xlsx(body: ArrayBuffer, title: string) {
  return new NextResponse(body, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": hh69ContentDisposition(hh69ExportFilename(title, hh69Now(), "xlsx")),
      "Content-Type": HH69_XLSX_TYPE,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * GET /admin/enroll/export?cohort=<id> — Excel file (.xlsx) of one project: every booking
 * (cancelled too) in booking order, and its class groups. Staff only; read with the staff session
 * so RLS applies.
 */
export async function GET(request: NextRequest) {
  const cohortId = request.nextUrl.searchParams.get("cohort");

  // Bypass preview: the sample cohort, no database.
  if (isAuthBypassEnabled() && request.nextUrl.searchParams.get("bypass") === "admin") {
    const cohort = hh69SampleCohorts.find((item) => item.id === cohortId) ?? hh69SampleCohorts[0];
    const sample = hh69AdminSample(cohort.id);
    return xlsx(hh69BookingsXlsx(cohort.title, sample.rounds, hh69SortBookings(sample.bookings), hh69Schedule(cohort)), cohort.title);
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
  const [cohort, rounds, bookings] = await Promise.all([hh69LoadCohort(db, cohortId), hh69LoadRounds(db, cohortId), hh69LoadBookings(db, cohortId)]);
  const error = cohort.error ?? rounds.error ?? bookings.error;
  if (error) {
    logDbError("hh69.export", error);
    return text(hh69SchemaMissing(error) ? "ฐานข้อมูลรับสมัครเรียนยังไม่พร้อม" : "ดึงข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง", 500);
  }
  if (!cohort.data) {
    return text("ไม่พบโครงการนี้", 404);
  }

  return xlsx(hh69BookingsXlsx(cohort.data.title, rounds.data, bookings.data, hh69Schedule(cohort.data)), cohort.data.title);
}
