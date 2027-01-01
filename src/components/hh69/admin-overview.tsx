import Link from "next/link";
import { BadgeX, CircleCheck, CircleDashed, Download } from "lucide-react";

import { hh69CancelBooking } from "@/app/admin/enroll/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Hh69AdminAutoRefresh } from "@/components/hh69/admin-auto-refresh";
import { Hh69CopyTextButton } from "@/components/hh69/admin-roster";
import { Hh69SeatBar, hh69RoundState } from "@/components/hh69/admin-rounds";
import { Hh69Required, hh69SectionTitle } from "@/components/hh69/admin-ui";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonPrimary, card, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { UNSET, formatPhone, formatThaiDateShort, formatThaiDateTime, phoneHref } from "@/lib/display";
import {
  type Hh69BookingFilter,
  type Hh69AdminCohortPhase,
  type Hh69Kpis,
  hh69ApplicantName,
  hh69BangkokClock,
  hh69ModeLabels,
  hh69AdminRoundLabel,
} from "@/lib/hh69/admin";
import { type Hh69ApplicantMember, hh69MemberState } from "@/lib/hh69/project-flow";
import { hh69OrderRounds } from "@/lib/hh69/series";
import type { Hh69Booking, Hh69Cohort, Hh69Round } from "@/lib/hh69/types";
import { appIcons } from "@/lib/icons";

/** Rows drawn in the table at most; the Excel export always has everything. */
export const HH69_TABLE_LIMIT = 1000;

const tableColumns =
  "lg:grid-cols-[2.5rem_8.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)]";
const cellLabel = "block text-xs text-ink-subtle lg:sr-only";

function Kpi({ hint, label, value }: { hint?: string; label: string; value: React.ReactNode }) {
  return (
    <div className={card}>
      <p className="text-sm font-medium text-ink-muted">{label}</p>
      <p className="mt-1 text-kpi font-semibold tabular-nums text-ink">{value}</p>
      {hint ? <p className="mt-1 text-xs text-ink-subtle">{hint}</p> : null}
    </div>
  );
}

/** Registration window in words: the mode, or "open … to close …" for the automatic one. */
export function hh69WindowText(cohort: Hh69Cohort) {
  if (cohort.mode !== "auto") return hh69ModeLabels[cohort.mode];
  const open = cohort.open_at ? formatThaiDateTime(cohort.open_at) : "เปิดทันทีเมื่อเผยแพร่";
  const close = cohort.close_at ? formatThaiDateTime(cohort.close_at) : "ไม่กำหนดเวลาปิด";
  return `${open} ถึง ${close}`;
}

export type Hh69OverviewProps = {
  /** Every booking of the project in booking order (cancelled too). */
  bookings: Hh69Booking[];
  bookingsHref: string;
  cohort: Hh69Cohort;
  kpis: Hh69Kpis;
  phase: Hh69AdminCohortPhase;
  /** CSV files of the project (/admin/enroll/report): one row per learner, one row per class */
  reportHrefs: { attendance: string; classes: string };
  rounds: Hh69Round[];
  roundsHref: string;
  settingsHref: string;
  updatedLabel: string;
};

function Step({ children, done, href, label }: { children: React.ReactNode; done: boolean; href: string; label: string }) {
  const Icon = done ? CircleCheck : CircleDashed;
  return (
    <li className="flex items-start gap-3">
      <Icon aria-hidden="true" className={`mt-0.5 size-5 shrink-0 ${done ? "text-success" : "text-ink-subtle"}`} />
      <span className="min-w-0 text-sm">
        <Link className="font-semibold text-ink underline-offset-4 hover:text-brand-600 hover:underline" href={href}>
          {label}
        </Link>
        <span className="sr-only">{done ? " (เสร็จแล้ว)" : " (ยังไม่ได้ทำ)"}</span>
        <span className="block text-ink-muted">{children}</span>
      </span>
    </li>
  );
}

/** ภาพรวม tab: what is left before sign-up opens, seat numbers, each group and the latest sign-ups. */
export function Hh69AdminOverview(props: Hh69OverviewProps) {
  const { bookings, cohort, kpis } = props;
  const rounds = hh69OrderRounds(props.rounds);
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const latest = bookings.filter((row) => !row.cancelled_at).slice(-5).reverse();
  const openRounds = rounds.filter((round) => round.is_open).length;
  const ready = cohort.is_published && openRounds > 0 && cohort.mode !== "closed";

  return (
    <div className="mt-6 grid gap-5">
      {!ready ? (
        <section className={`${card} grid gap-3`}>
          <h2 className={hh69SectionTitle}>ก่อนเปิดรับสมัคร</h2>
          <ol className="grid gap-3 sm:grid-cols-3">
            <Step done={openRounds > 0} href={props.roundsHref} label="1. เพิ่มกลุ่มเรียน">
              {rounds.length ? `มี ${rounds.length} กลุ่ม · เปิดรับ ${openRounds} กลุ่ม` : "ยังไม่มีกลุ่มเรียน"}
            </Step>
            <Step done={cohort.mode !== "closed"} href={props.settingsHref} label="2. ตั้งช่วงเปิดรับสมัคร">
              {hh69WindowText(cohort)}
            </Step>
            <Step done={cohort.is_published} href={props.settingsHref} label="3. เผยแพร่">
              {cohort.is_published ? "เผยแพร่แล้ว คนที่มีลิงก์เห็นหน้าสมัคร" : "ยังไม่เผยแพร่ เปิดได้ที่แท็บตั้งค่า"}
            </Step>
          </ol>
        </section>
      ) : null}

      <Hh69AdminAutoRefresh seconds={10} updatedLabel={props.updatedLabel} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi hint={`จากทั้งหมด ${kpis.capacity} ที่นั่ง`} label="สมัครแล้ว" value={kpis.booked} />
        <Kpi hint="นับเฉพาะกลุ่มที่เปิดรับ" label="ที่นั่งคงเหลือ" value={kpis.remaining} />
        <Kpi hint="นับรหัสพนักงานไม่ซ้ำ" label="จำนวนผู้สมัคร" value={kpis.applicants} />
        <Kpi hint={`จาก ${kpis.rounds} กลุ่ม`} label="กลุ่มที่เต็ม" value={kpis.fullRounds} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className={card}>
          <h2 className={hh69SectionTitle}>ที่นั่งแต่ละกลุ่มเรียน</h2>
          {rounds.length ? (
            <ul className="mt-3 grid gap-4">
              {rounds.map((round) => {
                const state = hh69RoundState(round);
                return (
                  <li key={round.id}>
                    <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-medium text-ink">
                        {hh69AdminRoundLabel(round)} <span className="text-ink-muted">· {round.coach}</span>
                      </span>
                      {state.label !== "เปิดรับ" ? <StatusBadge tone={state.tone}>{state.label}</StatusBadge> : null}
                    </p>
                    <div className="mt-1.5">
                      <Hh69SeatBar round={round} />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-ink-muted">ยังไม่มีกลุ่มเรียนในโครงการนี้ เพิ่มได้ที่แท็บ &quot;กลุ่มและผู้เรียน&quot;</p>
          )}
        </section>

        <section className={card}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={hh69SectionTitle}>สมัครล่าสุด</h2>
            <Link className="text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href={props.bookingsHref}>
              ดูผู้สมัครทั้งหมด
            </Link>
          </div>
          {latest.length ? (
            <ol className="mt-3 grid gap-3">
              {latest.map((row) => {
                const round = roundById.get(row.round_id);
                return (
                  <li className="text-sm" key={row.id}>
                    <p className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="font-semibold text-ink">{row.anonymized_at ? "ลบข้อมูลแล้ว" : hh69ApplicantName(row)}</span>
                      <span className="tabular-nums text-ink-muted">{hh69BangkokClock(row.created_at, { seconds: true })} น.</span>
                    </p>
                    <p className="text-ink-muted">
                      <span className="tabular-nums">{row.ref}</span> · {round ? hh69AdminRoundLabel(round) : UNSET}
                    </p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-ink-muted">ยังไม่มีคนสมัคร</p>
          )}
        </section>
      </div>

      <section aria-labelledby="report-files-title" className={card}>
        <h2 className={hh69SectionTitle} id="report-files-title">
          ไฟล์รายงานการเข้าเรียน
        </h2>
        <p className="mt-0.5 text-sm text-ink-muted">ไฟล์ CSV เปิดด้วย Excel ได้ ภาษาไทยอ่านได้ตามปกติ</p>
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          <a className={`${buttonClass("secondary", "md")} w-full sm:w-fit`} download href={props.reportHrefs.attendance}>
            <Download aria-hidden="true" className="size-4" />
            รายคน (มา สาย ขาด ทุกคาบ)
          </a>
          <a className={`${buttonClass("secondary", "md")} w-full sm:w-fit`} download href={props.reportHrefs.classes}>
            <Download aria-hidden="true" className="size-4" />
            รายคาบ (จำนวนคนแต่ละคาบ)
          </a>
        </div>
      </section>

    </div>
  );
}

export type Hh69BookingsProps = {
  /** Every booking of the project in booking order (cancelled too). */
  bookings: Hh69Booking[];
  bookingsFailed: boolean;
  bypass: boolean;
  /** Booking chosen with "ยกเลิก" (?cancel=), its reason form opens under the row. */
  cancelId: string | null;
  /** Same tab without search / round / cancelled filters. */
  clearFilterHref: string;
  cohort: Hh69Cohort;
  disabled: boolean;
  exportHref: string;
  filter: Hh69BookingFilter;
  /** Path of the project page; the search form submits to it. */
  formAction: string;
  /** Ready-made invitation for learners who are not members yet. */
  inviteText: string;
  /** Member behind each application; null when that could not be read. */
  members: Map<string, Hh69ApplicantMember> | null;
  /** Same tab with the filters but no cancel / status, for links and returnTo. */
  hrefFor: (extra: { cancel?: string | null }) => string;
  rounds: Hh69Round[];
  /** Shown filtered rows. */
  shown: Hh69Booking[];
  updatedLabel: string;
};

/** ผู้สมัคร tab: every sign-up of the project with search, CSV export and cancelling. */
export function Hh69AdminBookings(props: Hh69BookingsProps) {
  const { bookings, filter, shown } = props;
  const rounds = hh69OrderRounds(props.rounds);
  const DownloadIcon = appIcons.download;
  const SearchIcon = appIcons.search;
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const order = new Map(bookings.map((row, index) => [row.id, index + 1]));
  const returnTo = props.hrefFor({});
  const visible = shown.slice(0, HH69_TABLE_LIMIT);
  const withoutMember = props.members ? bookings.filter((row) => !row.cancelled_at && !row.anonymized_at && !props.members?.has(row.id)).length : 0;
  const filtered = Boolean(filter.q || filter.roundId || filter.showCancelled || filter.noMember);

  return (
    <div className="mt-6 grid gap-5">
      <Hh69AdminAutoRefresh seconds={10} updatedLabel={props.updatedLabel} />
      <section className="rounded-xl border border-line bg-white shadow-card" id="bookings">
        <div className="grid gap-3 border-b border-line px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className={hh69SectionTitle}>
                รายชื่อผู้สมัคร <span className="tabular-nums">{bookings.filter((row) => !row.cancelled_at).length}</span> รายการ
              </h2>
              <p className="text-sm text-ink-muted">เรียงตามลำดับการสมัคร (ใครยืนยันก่อนอยู่บน)</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {withoutMember ? <Hh69CopyTextButton className={buttonClass("secondary", "md")} label="คัดลอกข้อความชวนสมัครสมาชิก" text={props.inviteText} /> : null}
              <a className={buttonClass("secondary", "md")} download href={props.exportHref}>
                <DownloadIcon className="size-4" aria-hidden="true" />
                Export Excel
              </a>
            </div>
          </div>
          <form action={props.formAction} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem_auto_auto] md:items-end xl:grid-cols-[minmax(0,1fr)_16rem_auto_auto_auto]" method="get">
            <input name="tab" type="hidden" value="bookings" />
            {props.bypass ? <input name="bypass" type="hidden" value="admin" /> : null}
            <label className="block">
              <span className={fieldLabel}>ค้นหา</span>
              <input className={fieldInput} defaultValue={filter.q} name="q" placeholder="ชื่อ รหัสพนักงาน เบอร์โทร หรือเลขที่การจอง" type="search" />
            </label>
            <label className="block">
              <span className={fieldLabel}>กลุ่มเรียน</span>
              <select className={fieldInput} defaultValue={filter.roundId ?? ""} name="round">
                <option value="">ทุกกลุ่ม</option>
                {rounds.map((round) => (
                  <option key={round.id} value={round.id}>
                    {hh69AdminRoundLabel(round)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex h-11 items-center gap-2 text-sm font-medium text-ink">
              <input className="size-5 shrink-0 accent-brand-600" defaultChecked={filter.showCancelled} name="cancelled" type="checkbox" value="1" />
              แสดงที่ยกเลิก
            </label>
            {props.members ? (
              <label className="flex h-11 items-center gap-2 text-sm font-medium text-ink">
                <input className="size-5 shrink-0 accent-brand-600" defaultChecked={filter.noMember} name="nomember" type="checkbox" value="1" />
                ยังไม่สมัครสมาชิก ({withoutMember})
              </label>
            ) : null}
            <button className={buttonPrimary} type="submit">
              <SearchIcon className="size-4" aria-hidden="true" />
              ค้นหา
            </button>
          </form>
          <p className="text-sm text-ink-muted" role="status">
            {filtered ? `พบ ${shown.length} รายการ` : `${shown.length} รายการ`}
            {shown.length > visible.length ? ` · แสดง ${visible.length} รายการแรก ดูทั้งหมดใน Export Excel` : ""}
            {filtered ? (
              <>
                {" · "}
                <Link className="font-medium text-brand-600 underline-offset-4 hover:underline" href={props.clearFilterHref}>
                  ล้างตัวกรอง
                </Link>
              </>
            ) : null}
          </p>
        </div>

        {props.bookingsFailed ? (
          <p className="px-5 py-6 text-sm font-medium text-danger">โหลดรายชื่อผู้สมัครไม่สำเร็จ ลองโหลดหน้าใหม่</p>
        ) : visible.length ? (
          <>
            <div className={`hidden gap-3 border-b border-line bg-canvas px-5 py-2 text-xs font-medium text-ink-muted lg:grid ${tableColumns}`}>
              <span>#</span>
              <span>เลขที่ · เวลาจอง</span>
              <span>ชื่อ</span>
              <span>รหัสพนักงาน · สมาชิก</span>
              <span>โทร · LINE ID</span>
              <span>กลุ่มเรียน</span>
              <span>สถานะ</span>
            </div>
            <ul className="divide-y divide-line">
              {visible.map((row) => {
                const round = roundById.get(row.round_id);
                const hidden = Boolean(row.anonymized_at);
                const href = phoneHref(row.phone);
                const cancelling = props.cancelId === row.id && !row.cancelled_at;
                const member = props.members && !hidden && !row.cancelled_at ? hh69MemberState(props.members.get(row.id)) : null;
                return (
                  <li className={`scroll-mt-24 px-5 py-3 ${row.cancelled_at ? "bg-canvas" : ""}`} id={`booking-${row.id}`} key={row.id}>
                    <div className={`grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:items-start lg:gap-3 ${tableColumns}`}>
                      <span className="hidden font-semibold tabular-nums text-ink-muted lg:block">{order.get(row.id)}</span>
                      <span>
                        <span className={cellLabel}>เลขที่ · เวลาจอง</span>
                        <span className="block font-semibold tabular-nums text-ink">
                          <span className="lg:hidden">#{order.get(row.id)} · </span>
                          {row.ref}
                        </span>
                        <span className="block tabular-nums text-ink-muted">
                          {formatThaiDateShort(row.created_at)} {hh69BangkokClock(row.created_at, { seconds: true })}
                        </span>
                      </span>
                      <span className="min-w-0">
                        <span className={cellLabel}>ชื่อ</span>
                        <span className="block break-words font-semibold text-ink">{hidden ? "ลบข้อมูลแล้ว" : hh69ApplicantName(row)}</span>
                        {member?.memberId ? (
                          <Link className="mt-1 inline-block" href={`/admin/members/${member.memberId}`}>
                            <StatusBadge tone={member.tone}>{member.label}</StatusBadge>
                          </Link>
                        ) : member ? (
                          <span className="mt-1 inline-block">
                            <StatusBadge tone={member.tone}>{member.label}</StatusBadge>
                          </span>
                        ) : null}
                      </span>
                      <span className="min-w-0">
                        <span className={cellLabel}>รหัสพนักงาน · สมาชิก</span>
                        <span className="block break-all tabular-nums text-ink">{hidden ? UNSET : row.emp_id}</span>
                        <span className="block break-all tabular-nums text-ink-muted">{hidden ? "" : (row.member_no ?? UNSET)}</span>
                      </span>
                      <span className="min-w-0">
                        <span className={cellLabel}>โทร · LINE ID</span>
                        {hidden ? (
                          <span className="block text-ink-muted">{UNSET}</span>
                        ) : (
                          <>
                            {href ? (
                              <a className="block font-medium tabular-nums text-brand-600 underline-offset-4 hover:underline" href={href}>
                                {formatPhone(row.phone)}
                              </a>
                            ) : (
                              <span className="block tabular-nums text-ink">{formatPhone(row.phone)}</span>
                            )}
                            <span className="block break-all text-ink-muted">{row.line_id ? `LINE ${row.line_id}` : "ไม่มี LINE ID"}</span>
                          </>
                        )}
                      </span>
                      <span className="col-span-2 min-w-0 lg:col-span-1">
                        <span className={cellLabel}>กลุ่มเรียน</span>
                        <span className="block text-ink">{round ? hh69AdminRoundLabel(round) : UNSET}</span>
                        {round ? <span className="block text-ink-muted">{round.coach}</span> : null}
                      </span>
                      <span className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-1 lg:flex-col lg:items-start">
                        {row.cancelled_at ? (
                          <>
                            <StatusBadge tone="danger">ยกเลิกแล้ว</StatusBadge>
                            <span className="text-xs text-ink-muted">{row.cancel_reason ? `เหตุผล: ${row.cancel_reason}` : formatThaiDateTime(row.cancelled_at)}</span>
                          </>
                        ) : (
                          <>
                            <StatusBadge tone="success">ยืนยันแล้ว</StatusBadge>
                            {!cancelling ? (
                              <Link
                                className={buttonClass("ghost", "sm")}
                                href={`${props.hrefFor({ cancel: row.id })}#booking-${row.id}`}
                                scroll={false}
                              >
                                ยกเลิกการจอง
                              </Link>
                            ) : null}
                          </>
                        )}
                      </span>
                    </div>

                    {cancelling ? (
                      <form action={hh69CancelBooking} className="mt-3 grid gap-3 rounded-lg border border-danger/30 bg-danger-bg/40 p-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                        <input name="bookingId" type="hidden" value={row.id} />
                        <input name="returnTo" type="hidden" value={returnTo} />
                        <label className="block">
                          <span className={fieldLabel}>
                            เหตุผลที่ยกเลิก {row.ref}
                            <Hh69Required />
                          </span>
                          <input autoFocus className={fieldInputClass("md")} disabled={props.disabled} maxLength={300} minLength={2} name="reason" placeholder="เช่น ผู้สมัครขอยกเลิกทางโทรศัพท์" required />
                        </label>
                        <ConfirmSubmitButton
                          className={buttonClass("danger", "md")}
                          confirmLabel="ยกเลิกการจอง"
                          details={
                            <p>
                              {hidden ? row.ref : `${hh69ApplicantName(row)} · ${row.ref}`}
                              <br />
                              {round ? hh69AdminRoundLabel(round) : UNSET} ที่นั่งนี้จะว่างให้คนอื่นจองได้ทันที
                            </p>
                          }
                          disabled={props.disabled}
                          message="ยกเลิกการจองนี้"
                          title="ยกเลิกการจอง"
                        >
                          <BadgeX className="size-4" aria-hidden="true" />
                          ยกเลิกการจอง
                        </ConfirmSubmitButton>
                        <Link className={buttonClass("secondary", "md")} href={`${props.hrefFor({ cancel: null })}#booking-${row.id}`} scroll={false}>
                          ไม่ยกเลิก
                        </Link>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="px-5 py-6 text-sm text-ink-muted">{filtered ? "ไม่พบรายการที่ตรงกับตัวกรอง" : "ยังไม่มีคนสมัครในโครงการนี้"}</p>
        )}
      </section>
    </div>
  );
}
