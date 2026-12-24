import Link from "next/link";
import { ArrowLeft, BadgeCheck, Banknote, Undo2 } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass, card, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { getSessionRoles } from "@/lib/auth/session";
import { formatBaht, formatThaiDateShort } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { bangkokDate } from "@/lib/lessons/booking";
import { formatMonthLabel } from "@/lib/lessons/calendar";
import { loadCoachCodes } from "@/lib/lessons/coach-code-load";
import {
  type CoachPayRow,
  type CoachPayRun,
  type CoachPayState,
  coachPayApproveRoles,
  coachPayMarkPaidRoles,
  coachPayRoles,
  coachPayRows,
  coachPayRunTotals,
  coachPayState,
  coachPayStateLabel,
  coachPayTotals,
  coachPayUndoRoles,
  payMonth,
  payMonthOptions,
  payMonthOver,
} from "@/lib/lessons/coach-pay";
import { loadCoachPay, loadCoachPayRuns } from "@/lib/lessons/coach-pay-load";
import { formatHours } from "@/lib/lessons/coach-view";
import type { StatusTone } from "@/lib/status";

import { approveCoachPay, markCoachPayPaid, undoCoachPay } from "./actions";

type PageProps = { searchParams: Promise<{ bypass?: string; month?: string; status?: string }> };

const statusMessages: Record<string, string> = {
  "pay-already-paid": "เดือนนี้ของผู้สอนคนนี้บันทึกว่าจ่ายแล้ว จ่ายซ้ำหรืออนุมัติใหม่ไม่ได้",
  "pay-approved": "อนุมัติค่าสอนแล้ว เจ้าหน้าที่การเงินบันทึกวันที่จ่ายได้",
  "pay-bad-date": "วันที่จ่ายต้องอยู่ระหว่างวันที่ 1 ของเดือนนั้นถึงวันนี้",
  "pay-failed": "บันทึกไม่สำเร็จ กรุณาลองใหม่",
  "pay-forbidden": "คุณไม่มีสิทธิ์ทำรายการนี้",
  "pay-month-open": "ยังอนุมัติไม่ได้ ต้องรอให้สิ้นเดือนก่อน",
  "pay-no-rate": "ผู้สอนคนนี้ยังไม่ได้ตั้งค่าสอนต่อชั่วโมง",
  "pay-not-approved": "ต้องอนุมัติก่อนจึงบันทึกการจ่ายได้",
  "pay-nothing": "ผู้สอนคนนี้ไม่มีคาบที่สอนแล้วในเดือนนี้",
  "pay-paid": "บันทึกว่าจ่ายแล้ว",
  "pay-reapproved": "อนุมัติใหม่ด้วยตัวเลขล่าสุดแล้ว",
  "pay-still-paid": "ยกเลิกการอนุมัติไม่ได้ เพราะบันทึกว่าจ่ายแล้ว ยกเลิกการจ่ายก่อน",
  "pay-undone-approval": "ยกเลิกการอนุมัติแล้ว",
  "pay-undone-paid": "ยกเลิกบันทึกการจ่ายแล้ว",
  "pay-unchanged": "ไม่มีอะไรเปลี่ยน",
};

const successStatuses = new Set(["pay-approved", "pay-paid", "pay-reapproved", "pay-undone-approval", "pay-undone-paid"]);

const stateTone: Record<CoachPayState, StatusTone> = {
  approved: "info",
  changed: "warning",
  "month-open": "neutral",
  "no-rate": "warning",
  nothing: "neutral",
  paid: "success",
  "to-approve": "warning",
};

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

  const today = bangkokDate();
  const monthOver = payMonthOver(month, today);
  let rows: CoachPayRow[] = [];
  let runs = new Map<string, CoachPayRun>();
  let can = { approve: false, markPaid: false, undo: false };
  let forbidden = false;
  let failed = false;
  let outdated = false;
  if (access.isBypass) {
    rows = sampleRows();
    if (monthOver) {
      runs = new Map([["sample-1", { amount: 6000, approvedAt: `${month}-28T03:00:00Z`, approvedByName: "กรรมการตัวอย่าง", classes: 8, coachId: "sample-1", hours: 12, paidByName: null, paidNote: null, paidOn: null, rate: 500 }]]);
    }
  } else {
    const staff = await getStaffClub(coachPayRoles);
    if (staff.status !== "ok") forbidden = true;
    else {
      const codes = await loadCoachCodes(staff.supabase, staff.clubId);
      const [loaded, loadedRuns, roles] = await Promise.all([
        loadCoachPay(staff.supabase, staff.clubId, month, codes),
        loadCoachPayRuns(staff.supabase, staff.clubId, month),
        getSessionRoles(staff.userId),
      ]);
      rows = coachPayRows(loaded.items, loaded.coaches, loaded.rates, month);
      runs = loadedRuns.runs;
      failed = loaded.failed || loadedRuns.failed;
      outdated = loaded.outdated || loadedRuns.outdated;
      const mine = new Set(roles.filter((role) => role.club_id === staff.clubId).map((role) => role.role_key));
      can = {
        approve: coachPayApproveRoles.some((role) => mine.has(role)),
        markPaid: coachPayMarkPaidRoles.some((role) => mine.has(role)),
        undo: coachPayUndoRoles.some((role) => mine.has(role)),
      };
    }
  }
  const totals = coachPayTotals(rows);
  const runTotals = coachPayRunTotals(rows, runs);
  const statusMessage = params.status ? statusMessages[params.status] : null;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto grid w-full max-w-4xl gap-5">
        <Link className="-ml-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand-600 hover:underline" href={`/admin/reports${access.isBypass ? "?bypass=admin" : ""}`}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          รายงาน
        </Link>
        <PageHeader description="คาบและรอบที่สอนแล้วในเดือน คูณค่าสอนต่อชั่วโมง เมื่อสิ้นเดือนกรรมการอนุมัติ แล้วการเงินบันทึกวันที่จ่าย" title="สรุปค่าสอนรายเดือน" />
        {statusMessage ? (
          <StatusBanner floating tone={successStatuses.has(params.status ?? "") ? "success" : toneForStatus(params.status)}>
            {statusMessage}
          </StatusBanner>
        ) : null}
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
                  {runs.size || monthOver ? (
                    <p className="mt-1 text-sm text-ink-muted" data-pay-totals>
                      จ่ายแล้ว <span className="font-semibold tabular-nums text-ink">{formatBaht(runTotals.paid)}</span> · อนุมัติแล้วรอจ่าย{" "}
                      <span className="font-semibold tabular-nums text-ink">{formatBaht(runTotals.waiting)}</span> · ยังไม่อนุมัติ{" "}
                      <span className="font-semibold tabular-nums text-ink">{formatBaht(runTotals.unapproved)}</span>
                    </p>
                  ) : null}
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
                  {rows.map((row) => {
                    const run = runs.get(row.coachId);
                    const state = coachPayState(row, run, monthOver);
                    return (
                    <li className="scroll-mt-24 rounded-xl border border-line p-4" data-pay={row.coachId} id={`pay-${row.coachId}`} key={row.coachId}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="text-base font-semibold text-ink">
                          {row.name}
                          {row.code ? <span className="ml-2 text-sm font-normal tabular-nums text-ink-muted">{row.code}</span> : null}
                          <StatusBadge className="ml-2 align-middle" tone={stateTone[state]}>
                            {coachPayStateLabel(state)}
                          </StatusBadge>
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
                      <PayRunPanel can={can} isBypass={access.isBypass} month={month} row={row} run={run} state={state} today={today} />
                    </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-ink-muted">เดือนนี้ยังไม่มีคาบสอน</p>
              )}
              <p className="mt-3 text-xs text-ink-subtle">อนุมัติได้เมื่อสิ้นเดือน (กรรมการหรือผู้ดูแลชมรม) ตัวเลขที่อนุมัติจะไม่เปลี่ยนตาม ถ้ามีคาบมาเพิ่มภายหลังหน้านี้จะบอกให้อนุมัติใหม่ บันทึกการจ่าย (เจ้าหน้าที่การเงินหรือผู้ดูแลชมรม) ได้ครั้งเดียว จึงไม่จ่ายซ้ำ</p>
              <p className="mt-1 text-xs text-ink-subtle">นับคาบโครงการและรอบเรียนของชมรมที่ไม่ได้ยกเลิกและเลิกสอนแล้ว ชั่วโมงนับจากเวลาเริ่มถึงเวลาเลิก เหมือนหน้า &quot;ชั่วโมงสอน&quot; ของผู้สอน</p>
            </section>
          </>
        )}
      </section>
    </main>
  );
}

/** Under each instructor: what was approved and paid, and the next step for whoever may take it. */
function PayRunPanel({
  can,
  isBypass,
  month,
  row,
  run,
  state,
  today,
}: {
  can: { approve: boolean; markPaid: boolean; undo: boolean };
  isBypass: boolean;
  month: string;
  row: CoachPayRow;
  run: CoachPayRun | undefined;
  state: CoachPayState;
  today: string;
}) {
  const off = isBypass;
  const hidden = (
    <>
      <input name="month" type="hidden" value={month} />
      <input name="coachId" type="hidden" value={row.coachId} />
    </>
  );
  const showApprove = can.approve && (state === "to-approve" || state === "changed");
  const showPaid = can.markPaid && (state === "approved" || state === "changed") && run;
  if (!run && !showApprove) return null;

  return (
    <div className="mt-3 grid gap-3 border-t border-line pt-3 text-sm">
      {run ? (
        <p className="text-ink-muted">
          อนุมัติ <span className="font-semibold tabular-nums text-ink">{formatBaht(run.amount)}</span> ({run.classes} คาบ, {formatHours(run.hours)} ชม. × {formatBaht(run.rate)})
          {run.approvedByName ? ` โดย ${run.approvedByName}` : ""} เมื่อ {formatThaiDateShort(run.approvedAt)}
          {run.paidOn ? (
            <>
              {" · "}
              <span className="font-semibold text-success">จ่ายแล้ว {formatThaiDateShort(run.paidOn)}</span>
              {run.paidByName ? ` บันทึกโดย ${run.paidByName}` : ""}
              {run.paidNote ? ` · ${run.paidNote}` : ""}
            </>
          ) : null}
        </p>
      ) : null}
      {state === "changed" && run && !run.paidOn ? (
        <p className="text-warning">ตอนนี้คำนวณได้ {row.amount === null ? "—" : formatBaht(row.amount)} ไม่ตรงกับที่อนุมัติ อนุมัติใหม่ก่อนจ่าย</p>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        {showApprove ? (
          <form action={approveCoachPay}>
            {hidden}
            <ConfirmSubmitButton
              className={buttonClass("primary", "sm")}
              confirmLabel="อนุมัติ"
              disabled={off}
              message={`${row.name}: ${row.classes} คาบ ${formatHours(row.hours)} ชม. เป็นเงิน ${row.amount === null ? "—" : formatBaht(row.amount)} ตัวเลขนี้จะถูกเก็บไว้ ไม่เปลี่ยนตามภายหลัง`}
              title={state === "changed" ? "อนุมัติใหม่ด้วยตัวเลขล่าสุด?" : "อนุมัติค่าสอนเดือนนี้?"}
              tone="primary"
            >
              <BadgeCheck aria-hidden="true" className="size-4" />
              {state === "changed" ? "อนุมัติใหม่" : "อนุมัติ"}
            </ConfirmSubmitButton>
          </form>
        ) : null}
        {showPaid && state === "approved" ? (
          <form action={markCoachPayPaid} className="flex flex-wrap items-end gap-2">
            {hidden}
            <label className="block">
              <span className={fieldLabel}>วันที่จ่าย</span>
              <input className={fieldInputClass("sm")} defaultValue={today} disabled={off} max={today} min={`${month}-01`} name="paidOn" required type="date" />
            </label>
            <label className="block min-w-0 flex-1">
              <span className={fieldLabel}>หมายเหตุ (ไม่บังคับ)</span>
              <input className={fieldInputClass("sm")} disabled={off} maxLength={200} name="note" placeholder="เช่น โอนเข้าบัญชี" />
            </label>
            <SubmitButton className={buttonClass("secondary", "sm")} disabled={off} pendingText="กำลังบันทึก...">
              <Banknote aria-hidden="true" className="size-4" />
              บันทึกว่าจ่ายแล้ว
            </SubmitButton>
          </form>
        ) : null}
        {can.undo && run ? (
          <form action={undoCoachPay}>
            {hidden}
            <input name="what" type="hidden" value={run.paidOn ? "paid" : "approval"} />
            <ConfirmSubmitButton
              className={buttonClass("ghost", "sm")}
              confirmLabel={run.paidOn ? "ยกเลิกบันทึกการจ่าย" : "ยกเลิกการอนุมัติ"}
              disabled={off}
              message={run.paidOn ? "ใช้เมื่อบันทึกผิดเท่านั้น ระบบเก็บประวัติไว้ในบันทึกการแก้ไข" : "ผู้สอนคนนี้จะกลับไปเป็นรออนุมัติ"}
              title={run.paidOn ? "ยกเลิกบันทึกการจ่าย?" : "ยกเลิกการอนุมัติ?"}
            >
              <Undo2 aria-hidden="true" className="size-4" />
              {run.paidOn ? "ยกเลิกบันทึกการจ่าย" : "ยกเลิกการอนุมัติ"}
            </ConfirmSubmitButton>
          </form>
        ) : null}
      </div>
    </div>
  );
}
