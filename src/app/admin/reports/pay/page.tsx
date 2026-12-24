import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { LoadErrorBanner, StatusBanner } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass, card, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { formatBaht } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { bangkokDate } from "@/lib/lessons/booking";
import { formatMonthLabel } from "@/lib/lessons/calendar";
import { loadCoachCodes } from "@/lib/lessons/coach-code-load";
import { type CoachPayRow, coachPayRoles, coachPayRows, coachPayTotals, payMonth, payMonthOptions } from "@/lib/lessons/coach-pay";
import { loadCoachPay } from "@/lib/lessons/coach-pay-load";
import { formatHours } from "@/lib/lessons/coach-view";

type PageProps = { searchParams: Promise<{ bypass?: string; month?: string }> };

/** Preview (bypass mode): two instructors, one without a rate yet. No real names. */
function sampleRows(): CoachPayRow[] {
  return [
    { amount: 6000, classes: 8, code: "PEAGC-TP/GI-01", coachId: "sample-1", hours: 12, memberId: null, name: "ผู้สอนตัวอย่าง หนึ่ง", planned: 2, rate: 500 },
    { amount: null, classes: 3, code: "PEAGC-TP/GI-02", coachId: "sample-2", hours: 4.5, memberId: null, name: "ผู้สอนตัวอย่าง สอง", planned: 0, rate: null },
  ];
}

/**
 * "สรุปค่าสอนรายเดือน": per instructor, the classes and rounds already taught in the month, their
 * hours (counted as /coach counts ชั่วโมงสอน), the hourly rate and the amount, with a CSV.
 */
export default async function CoachPayPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: "/admin/reports/pay", requiredRole: "admin", searchParams: params });
  await requireAdminArea("reports", access);
  const thisMonth = bangkokDate().slice(0, 7);
  const month = payMonth(params.month, thisMonth);

  let rows: CoachPayRow[] = [];
  let forbidden = false;
  let failed = false;
  let outdated = false;
  if (access.isBypass) {
    rows = sampleRows();
  } else {
    const staff = await getStaffClub(coachPayRoles);
    if (staff.status !== "ok") forbidden = true;
    else {
      const codes = await loadCoachCodes(staff.supabase, staff.clubId);
      const loaded = await loadCoachPay(staff.supabase, staff.clubId, month, codes);
      rows = coachPayRows(loaded.items, loaded.coaches, loaded.rates, month);
      failed = loaded.failed;
      outdated = loaded.outdated;
    }
  }
  const totals = coachPayTotals(rows);

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto grid w-full max-w-4xl gap-5">
        <Link className="-ml-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand-600 hover:underline" href={`/admin/reports${access.isBypass ? "?bypass=admin" : ""}`}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          รายงาน
        </Link>
        <PageHeader description="คาบและรอบที่สอนแล้วในเดือน คูณค่าสอนต่อชั่วโมงของผู้สอนแต่ละคน" title="สรุปค่าสอนรายเดือน" />
        {access.isBypass ? <StatusBanner tone="warning">โหมดทดลอง: ตัวเลขเป็นข้อมูลตัวอย่าง</StatusBanner> : null}
        {forbidden ? <StatusBanner tone="error">ดูค่าสอนได้เฉพาะผู้ดูแลชมรม กรรมการ เจ้าหน้าที่การเงิน หรือผู้ตรวจสอบ</StatusBanner> : null}
        <LoadErrorBanner className="" error={outdated || failed ? { labels: ["ค่าสอน"], outdated } : null} />

        {forbidden ? null : (
          <>
            <form className={`${card} flex flex-col gap-3 sm:flex-row sm:items-end`} method="get">
              {access.isBypass ? <input name="bypass" type="hidden" value="admin" /> : null}
              <label className="block min-w-0 flex-1">
                <span className={fieldLabel}>เดือน</span>
                <select className={fieldInputClass("md")} defaultValue={month} name="month">
                  {payMonthOptions(thisMonth).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className={`${buttonClass("primary", "md")} min-h-11`} type="submit">
                แสดง
              </button>
            </form>

            <section aria-labelledby="pay-title" className={card}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-h3 font-semibold text-ink" id="pay-title">
                    {formatMonthLabel(`${month}-01`)}
                  </h2>
                  <p className="mt-1 text-sm text-ink-muted">
                    รวม <span className="font-semibold tabular-nums text-ink">{formatBaht(totals.amount)}</span> · สอนแล้ว {totals.classes} คาบ ({formatHours(totals.hours)} ชม.)
                  </p>
                </div>
                {!access.isBypass && rows.length ? (
                  <a className={`${buttonClass("secondary", "sm")} min-h-11`} href={`/admin/reports/pay/export?month=${month}`}>
                    <appIcons.download aria-hidden="true" className="size-4" />
                    ดาวน์โหลด CSV
                  </a>
                ) : null}
              </div>
              {totals.noRate ? (
                <StatusBanner className="mt-3" tone="warning">
                  ผู้สอน {totals.noRate} คนยังไม่ได้ตั้งค่าสอนต่อชั่วโมง ตั้งได้ที่ รายชื่อสมาชิก &gt; แก้ไข &gt; ค่าสอน
                </StatusBanner>
              ) : null}
              {rows.length ? (
                <ul className="mt-4 grid gap-3">
                  {rows.map((row) => (
                    <li className="rounded-xl border border-line p-4" key={row.coachId}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="text-base font-semibold text-ink">
                          {row.name}
                          {row.code ? <span className="ml-2 text-sm font-normal tabular-nums text-ink-muted">{row.code}</span> : null}
                        </p>
                        <p className="text-h3 font-semibold tabular-nums text-ink">{row.amount === null ? "—" : formatBaht(row.amount)}</p>
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                        <div>
                          <dt className="text-ink-muted">สอนแล้ว</dt>
                          <dd className="font-semibold tabular-nums text-ink">{row.classes} คาบ</dd>
                        </div>
                        <div>
                          <dt className="text-ink-muted">ชั่วโมง</dt>
                          <dd className="font-semibold tabular-nums text-ink">{formatHours(row.hours)} ชม.</dd>
                        </div>
                        <div>
                          <dt className="text-ink-muted">ค่าสอนต่อชั่วโมง</dt>
                          <dd className="font-semibold tabular-nums text-ink">
                            {row.rate === null ? (
                              row.memberId && !access.isBypass ? (
                                <Link className="inline-flex min-h-11 items-center text-brand-600 underline-offset-4 hover:underline" href={`/admin/members?member=${row.memberId}#member-${row.memberId}`}>
                                  ตั้งค่าสอน
                                </Link>
                              ) : (
                                "ยังไม่ได้ตั้ง"
                              )
                            ) : (
                              formatBaht(row.rate)
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-ink-muted">ยังไม่ถึงในเดือนนี้</dt>
                          <dd className="font-semibold tabular-nums text-ink">{row.planned} คาบ</dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-ink-muted">เดือนนี้ยังไม่มีคาบสอน</p>
              )}
              <p className="mt-3 text-xs text-ink-subtle">นับคาบโครงการและรอบเรียนของชมรมที่ไม่ได้ยกเลิกและเลิกสอนแล้ว ชั่วโมงนับจากเวลาเริ่มถึงเวลาเลิก เหมือนหน้า &quot;ชั่วโมงสอน&quot; ของผู้สอน</p>
            </section>
          </>
        )}
      </section>
    </main>
  );
}
