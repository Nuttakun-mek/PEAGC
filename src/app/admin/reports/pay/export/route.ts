import { NextResponse } from "next/server";

import { getStaffClub } from "@/lib/auth/staff";
import { csvResponseInit, toCsv } from "@/lib/csv";
import { bangkokDate } from "@/lib/lessons/booking";
import { loadCoachCodes } from "@/lib/lessons/coach-code-load";
import { coachPayCsvRows, coachPayRoles, coachPayRows, payMonth } from "@/lib/lessons/coach-pay";
import { loadCoachPay } from "@/lib/lessons/coach-pay-load";

/** CSV of "สรุปค่าสอนรายเดือน" for ?month=YYYY-MM (this month when missing). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const staff = await getStaffClub(coachPayRoles);
  if (staff.status === "anonymous") {
    return NextResponse.redirect(new URL("/login?next=/admin/reports/pay", request.url));
  }
  if (staff.status === "forbidden") {
    return new NextResponse("ไม่มีสิทธิ์เข้าถึง", { status: 403 });
  }

  const month = payMonth(url.searchParams.get("month"), bangkokDate().slice(0, 7));
  const codes = await loadCoachCodes(staff.supabase, staff.clubId);
  const loaded = await loadCoachPay(staff.supabase, staff.clubId, month, codes);
  if (loaded.failed || loaded.outdated) {
    return new NextResponse("อ่านข้อมูลค่าสอนไม่สำเร็จ ลองอีกครั้ง", { status: 500 });
  }
  const { header, rows } = coachPayCsvRows(coachPayRows(loaded.items, loaded.coaches, loaded.rates, month));
  return new NextResponse(toCsv(header, rows), csvResponseInit(`coach-pay-${month}.csv`));
}
