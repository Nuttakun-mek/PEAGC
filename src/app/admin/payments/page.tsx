import Link from "next/link";
import { ChevronDown, FileSpreadsheet, Landmark, Search } from "lucide-react";

import { LoadErrorBanner, StatusBanner } from "@/components/status-banner";
import { FilterSelect } from "@/components/ui/filter-select";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonPrimary, buttonSecondary, fieldInputClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { formatBaht, formatPhone, formatThaiDateTime } from "@/lib/display";
import { registrationStatusLabels } from "@/lib/events/pairing";
import { pickFilter } from "@/lib/filters";
import { isUuid } from "@/lib/lessons/admin";
import { bangkokToday } from "@/lib/membership/lifecycle";
import { decisionProblems, financeRoles } from "@/lib/payments/decision";
import { paymentPurposeLabels } from "@/lib/payments/labels";
import {
  type ItemPaymentRow,
  type RegistrationRow,
  type ReviewRow,
  type ReviewStage,
  confirmedLine,
  entryRow,
  itemRow,
  reviewStageLabels,
  reviewStageOrder,
  sortReviewRows,
} from "@/lib/payments/review-rows";
import { type SlipCheck, slipChecks, slipHeadline } from "@/lib/payments/slip-checks";
import { loadStatement } from "@/lib/payments/statement-load";
import type { StatusTone } from "@/lib/status";
import { collectLoadErrors } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { ReviewPanel } from "./review-panel";
import { sampleItemPayments, sampleRegistrations } from "./sample";

type AdminPaymentsPageProps = {
  searchParams: Promise<{ bypass?: string; event?: string; payment?: string; purpose?: string; q?: string; registration?: string; show?: string; stage?: string; status?: string }>;
};

/** The newest rows of each kind that are read; choosing an event reads all of that event. */
const ROW_LIMIT = 500;
/** Rows drawn at first; every one of them carries a form. */
const SHOW_STEP = 20;

const purposeTabs = ["all", "event", "lesson_package", "membership_fee"] as const;
type PurposeTab = (typeof purposeTabs)[number];

const stageTones: Record<ReviewStage, StatusTone> = {
  approved: "success",
  awaiting_payment: "neutral",
  awaiting_review: "warning",
  not_required: "neutral",
  refund_due: "warning",
  refunded: "neutral",
  rejected: "danger",
  waitlist: "warning",
};

const toneDot: Record<StatusTone, string> = { danger: "bg-danger", info: "bg-info", neutral: "bg-neutral/60", success: "bg-success", warning: "bg-warning" };

const cards: Array<{ hint: string; stage: ReviewStage }> = [
  { hint: "ส่งสลิปแล้ว รอคุณตรวจ", stage: "awaiting_review" },
  { hint: "ยกเลิกหรือไม่ได้ที่นั่งหลังส่งสลิป", stage: "refund_due" },
  { hint: "ยังไม่ส่งสลิป", stage: "awaiting_payment" },
  { hint: "รอส่งสลิปใหม่", stage: "rejected" },
  { hint: "อนุมัติแล้ว", stage: "approved" },
];

/** Entry statuses that say something the state of the money does not. */
const entryNotes = ["pending_review", "waitlist", "checked_in", "no_show", "cancelled"];

const kept = (status: string) => `รับยอดเงินและออกใบเสร็จแล้ว สถานะผู้สมัครยังเป็น “${registrationStatusLabels[status]}”`;
const resultMessages: Record<string, string> = {
  ...decisionProblems,
  "payment-approved": "อนุมัติแล้ว และออกใบเสร็จแล้ว",
  "payment-approved-cancelled": `${kept("cancelled")} ต้องคืนเงินให้ผู้สมัคร`,
  "payment-approved-checked_in": kept("checked_in"),
  "payment-approved-no_show": kept("no_show"),
  "payment-approved-pending_review": `${kept("pending_review")} จนกว่าจะตรวจใบสมัครเสร็จ`,
  "payment-approved-waitlist": `${kept("waitlist")} ถ้าไม่ได้ที่นั่ง หลังวันแข่งรายการนี้จะไปอยู่ที่ “ต้องคืนเงิน”`,
  "payment-pending": "เปลี่ยนเป็น “รอชำระ” แล้ว",
  "payment-refunded": "บันทึกว่าคืนเงินแล้ว ผู้สมัครเห็นในหน้าของตัวเอง",
  "payment-rejected": "บันทึกว่าไม่อนุมัติแล้ว ผู้โอนเห็นเหตุผลในหน้าของตัวเอง",
  "payment-review": "เปลี่ยนเป็น “รอตรวจสลิป” แล้ว",
};

function resultTone(status: string) {
  if (status in decisionProblems) return "error";
  return status === "payment-approved-cancelled" ? "warning" : "success";
}

/** Desktop columns, shared by the header row and every list row. */
const columns = "lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_8.5rem]";

const paymentColumns = `id, amount, status, transferred_at, note, slip_file_id, payer_name, slip_transaction_ref, created_at, description, verification, receipt_no,
  files(mime_type, object_path, deleted_at), bank_statement_lines(amount, booked_at, has_time)`;

async function loadPayments(clubId: string, eventId: string | null, isFinance: boolean) {
  const supabase = await createClient();
  // Entries that ended are only of interest when money came with them.
  const registrations = (ended: boolean) => {
    let query = supabase
      .from("event_registrations")
      .select(
        `id, event_id, guest_name, status, division, created_at, members(full_name, member_code, phone, email), event_entries(ref, phone),
         events(name, venue, event_date, member_price, status, slip_with_entry), payment_records${ended ? "!inner" : ""}(${paymentColumns})`,
      )
      .eq("club_id", clubId);
    if (eventId) query = query.eq("event_id", eventId);
    query = ended
      ? query.in("status", ["cancelled", "no_show"]).in("payment_records.status", ["review", "approved", "refunded"])
      : query.not("status", "in", "(cancelled,no_show)");
    return query.order("created_at", { ascending: false }).limit(ROW_LIMIT);
  };

  const [open, ended, items, events, statement] = await Promise.all([
    registrations(false),
    registrations(true),
    supabase
      .from("payment_records")
      .select(`${paymentColumns}, purpose, members(full_name, member_code, phone, email)`)
      .eq("club_id", clubId)
      .neq("purpose", "event")
      .order("created_at", { ascending: false })
      .limit(ROW_LIMIT),
    supabase.from("events").select("id, name").eq("club_id", clubId).is("archived_at", null).order("event_date", { ascending: false }).limit(80),
    isFinance ? loadStatement(supabase, clubId) : null,
  ]);
  return {
    cut: open.data?.length === ROW_LIMIT,
    error: collectLoadErrors("admin.payments", [
      { error: open.error ?? ended.error, label: "รายการสมัคร" },
      { error: items.error, label: "ค่าแพ็กเกจเรียนและค่าบำรุง" },
      { error: events.error, label: "กิจกรรม" },
      { error: statement?.error ?? null, label: "รายการเดินบัญชี" },
    ]),
    events: (events.data ?? []) as Array<{ id: string; name: string }>,
    items: (items.data ?? []) as unknown as ItemPaymentRow[],
    registrations: [...(open.data ?? []), ...(ended.data ?? [])] as unknown as RegistrationRow[],
    statement,
  };
}

const sample: Awaited<ReturnType<typeof loadPayments>> = {
  cut: false,
  error: null,
  events: [{ id: "sample-event-1", name: "คัดตัวนักกีฬา" }],
  items: sampleItemPayments,
  registrations: sampleRegistrations,
  statement: null,
};

/** One row of the list, as long as it is closed. */
function RowSummary({ canDecide, checks, row, showPurpose }: { canDecide: boolean; checks: SlipCheck[]; row: ReviewRow; showPurpose: boolean }) {
  const { payment, registration } = row;
  const toDo = canDecide && (row.stage === "awaiting_review" || row.stage === "refund_due");
  const headline = row.stage === "awaiting_review" ? slipHeadline(checks) : null;
  return (
    <summary
      className={`grid cursor-pointer list-none gap-3 px-5 py-4 outline-none transition hover:bg-canvas focus-visible:bg-canvas focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand-600/20 lg:items-center lg:gap-4 ${columns} [&::-webkit-details-marker]:hidden`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-ink">{row.name}</p>
          <StatusBadge tone={stageTones[row.stage]}>{reviewStageLabels[row.stage]}</StatusBadge>
          {registration && entryNotes.includes(registration.status) && registration.status !== row.stage ? (
            <StatusBadge kind="registration" status={registration.status}>
              {registrationStatusLabels[registration.status]}
            </StatusBadge>
          ) : null}
          {headline ? <StatusBadge tone={headline.tone}>{headline.label}</StatusBadge> : null}
        </div>
        <p className="mt-1 text-sm text-ink-muted">{[row.who, row.division, row.phone ? formatPhone(row.phone) : row.email].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="min-w-0 text-sm">
        <p className="text-ink">
          {showPurpose && row.purpose !== "event" ? <span className="font-medium text-ink-muted">{paymentPurposeLabels[row.purpose]} · </span> : null}
          {row.title}
        </p>
        <p className="mt-0.5 text-ink-muted">{row.subtitle}</p>
      </div>
      <div className="text-sm">
        <p className="font-semibold tabular-nums text-ink">{formatBaht(payment?.amount ?? row.expected)}</p>
        <p className="mt-0.5 text-ink-muted">{payment?.slip_file_id ? `โอน ${formatThaiDateTime(payment.transferred_at)}` : canDecide ? "ยังไม่มีสลิป" : null}</p>
      </div>
      <span className={`${buttonClass(toDo ? "primary" : "secondary", "sm")} w-full group-open:bg-brand-50 group-open:text-brand-600 lg:w-auto lg:justify-self-end`}>
        {!toDo ? "รายละเอียด" : row.stage === "refund_due" ? "คืนเงิน" : "ตรวจสลิป"}
        <ChevronDown className="size-4 transition group-open:rotate-180" aria-hidden="true" />
      </span>
    </summary>
  );
}

export default async function AdminPaymentsPage({ searchParams }: AdminPaymentsPageProps) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: "/admin/payments", requiredRole: "admin", searchParams: params });
  await requireAdminArea("payments", access);

  const q = params.q?.trim() ?? "";
  // `stage` is the list filter; `status` only carries the result of the last save.
  const selectedStage = pickFilter(params.stage, reviewStageOrder);
  const selectedPurpose = pickFilter(params.purpose, purposeTabs) as PurposeTab;
  const byEvent = selectedPurpose === "all" || selectedPurpose === "event";
  const selectedEvent = byEvent && params.event && (access.isBypass || isUuid(params.event)) ? params.event : "";
  const isFinance = access.isBypass || (await getSessionRoleKeys(access.clubId)).some((role) => financeRoles.includes(role));
  const data = access.isBypass || !access.clubId ? sample : await loadPayments(access.clubId, selectedEvent || null, isFinance);
  const matches = data.statement?.matches;
  const today = bangkokToday();

  const allRows = sortReviewRows([...data.registrations.flatMap((registration) => entryRow(registration, today) ?? []), ...data.items.map(itemRow)]);
  // Purpose, event and search narrow the list first; tab and stage counters are computed on that
  // set so each says how many rows its filter will show.
  const searched = allRows.filter((row) => row.searchText.includes(q.toLowerCase()));
  const inPurpose = (row: ReviewRow, purpose: PurposeTab) => purpose === "all" || row.purpose === purpose;
  const scoped = searched.filter((row) => inPurpose(row, selectedPurpose) && (!selectedEvent || row.eventId === selectedEvent));
  const inStage = (stage: string) => scoped.filter((row) => row.stage === stage);
  const visible = selectedStage === "all" ? scoped : inStage(selectedStage);
  const isOpen = (row: ReviewRow) => (params.registration ? row.registration?.id === params.registration : Boolean(params.payment) && row.payment?.id === params.payment);
  const show = Math.max(Number(params.show) || SHOW_STEP, visible.findIndex(isOpen) + 1);
  const readyToConfirm = data.statement?.payments.filter((payment) => payment.status === "review" && matches?.get(payment.id)?.state === "sure").length ?? 0;

  const suffix = access.isBypass ? "?bypass=admin" : "";
  const listHref = (next: { purpose?: PurposeTab; show?: number; stage?: string }) => {
    const purpose = next.purpose ?? selectedPurpose;
    const stage = next.stage ?? selectedStage;
    const query = new URLSearchParams();
    if (access.isBypass) query.set("bypass", "admin");
    if (purpose !== "all") query.set("purpose", purpose);
    if (selectedEvent && (purpose === "all" || purpose === "event")) query.set("event", selectedEvent);
    if (q) query.set("q", q);
    if (stage !== "all") query.set("stage", stage);
    if (next.show) query.set("show", String(next.show));
    return `/admin/payments${query.size ? `?${query}` : ""}`;
  };
  const keep = { event: selectedEvent, purpose: selectedPurpose === "all" ? "" : selectedPurpose, q, stage: selectedStage === "all" ? "" : selectedStage };
  const isFiltered = Boolean(selectedStage !== "all" || selectedEvent || selectedPurpose !== "all" || q);
  const resultMessage = params.status ? resultMessages[params.status] : null;

  return (
    <main className="min-h-screen px-4 py-6 text-ink">
      <section className="mx-auto w-full max-w-7xl">
        <PageHeader
          actions={
            <>
              {isFinance ? (
                <Link className={buttonSecondary} href={`/admin/payments/statement${suffix}`}>
                  <FileSpreadsheet className="size-4" aria-hidden="true" />
                  รายการเดินบัญชี
                </Link>
              ) : null}
              <Link className={buttonSecondary} href={`/admin/payments/settings${suffix}`}>
                <Landmark className="size-4" aria-hidden="true" />
                บัญชีรับเงิน
              </Link>
            </>
          }
          description="เปิดดูสลิป เทียบกับรายการจริงของธนาคาร แล้วกดอนุมัติหรือไม่อนุมัติ"
          title="ตรวจสลิป"
        />

        {resultMessage && params.status ? (
          <StatusBanner floating tone={resultTone(params.status)}>
            {resultMessage}
          </StatusBanner>
        ) : null}
        <LoadErrorBanner error={data.error} />
        {access.isBypass ? (
          <StatusBanner className="mt-5" tone="warning">
            โหมดทดลอง: แสดงข้อมูลตัวอย่าง กดบันทึกไม่ได้
          </StatusBanner>
        ) : null}
        {isFinance ? null : (
          <StatusBanner className="mt-5" tone="info">
            บัญชีนี้ดูสลิปและอนุมัติเงินไม่ได้ ผู้ดูแลระบบหรือเจ้าหน้าที่การเงินเป็นผู้ตรวจ
          </StatusBanner>
        )}
        {readyToConfirm ? (
          <StatusBanner className="mt-5" tone="info">
            พบเงินเข้าที่ตรงกับสลิปที่รอตรวจ {readyToConfirm.toLocaleString("th-TH")} ใบ{" "}
            <Link className="font-semibold underline underline-offset-4" href="/admin/payments/statement">
              ดูและยืนยันพร้อมกัน
            </Link>
          </StatusBanner>
        ) : null}

        <nav aria-label="ประเภทการชำระเงิน" className="mt-6 flex gap-1 overflow-x-auto border-b border-line">
          {purposeTabs.map((tab) => {
            const active = selectedPurpose === tab;
            const waiting = searched.filter((row) => inPurpose(row, tab) && row.stage === "awaiting_review").length;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition ${active ? "border-brand-600 text-brand-600" : "border-transparent text-ink-muted hover:text-ink"}`}
                href={listHref({ purpose: tab })}
                key={tab}
              >
                {tab === "all" ? "ทั้งหมด" : paymentPurposeLabels[tab]}
                {waiting ? (
                  <span className="rounded-full bg-warning-bg px-2 text-xs font-semibold leading-5 text-warning tabular-nums">
                    <span className="sr-only">รอตรวจ </span>
                    {waiting.toLocaleString("th-TH")}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
          {cards.map(({ hint, stage }) => {
            const active = selectedStage === stage;
            return (
              <Link
                aria-current={active ? "true" : undefined}
                className={`rounded-xl border bg-white p-4 shadow-card transition last:col-span-2 lg:last:col-span-1 ${active ? "border-brand-600 ring-4 ring-brand-600/10" : "border-line hover:border-brand-600/40"}`}
                href={listHref({ stage: active ? "all" : stage })}
                key={stage}
              >
                <p className="flex items-center gap-2 text-sm font-medium text-ink-muted">
                  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${toneDot[stageTones[stage]]}`} />
                  {reviewStageLabels[stage]}
                </p>
                <p className="mt-2 text-kpi font-semibold tabular-nums text-ink">{inStage(stage).length.toLocaleString("th-TH")}</p>
                <p className="mt-1 text-xs text-ink-subtle">{hint}</p>
              </Link>
            );
          })}
        </div>

        <section aria-labelledby="payments-list-title" className="mt-6 scroll-mt-20 rounded-xl border border-line bg-white shadow-card" id="payments-list">
          <div className="border-b border-line p-5">
            <h2 className="text-h3 font-semibold text-ink" id="payments-list-title">
              {selectedStage === "all" ? "ทุกสถานะ" : reviewStageLabels[selectedStage as ReviewStage]}{" "}
              <span className="tabular-nums">{visible.length.toLocaleString("th-TH")}</span> รายการ
            </h2>
            <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-center">
              <form className="flex min-w-0 gap-2 lg:w-96">
                {access.isBypass ? <input name="bypass" type="hidden" value="admin" /> : null}
                {Object.entries(keep).map(([name, value]) => (value && name !== "q" ? <input key={name} name={name} type="hidden" value={value} /> : null))}
                <label className="relative block min-w-0 flex-1">
                  <span className="sr-only">ค้นหาด้วยชื่อ เลขสมาชิก เลขใบสมัคร เบอร์โทร หรือเลขอ้างอิง</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden="true" />
                  <input className={`${fieldInputClass("md", { margin: false })} pl-10`} defaultValue={q} name="q" placeholder="ชื่อ เลข หรือเบอร์โทร" type="search" />
                </label>
                <button className={buttonPrimary} type="submit">
                  ค้นหา
                </button>
              </form>
              <div className="flex items-center gap-2 overflow-x-auto lg:flex-wrap lg:overflow-visible">
                {byEvent ? (
                  <FilterSelect
                    allLabel="ทุกกิจกรรม"
                    label="กิจกรรม"
                    name="event"
                    options={data.events.map((event) => ({ label: event.name, value: event.id }))}
                    resets={["show", "registration", "payment"]}
                    value={selectedEvent}
                  />
                ) : null}
                <FilterSelect
                  allLabel="ทุกสถานะ"
                  label="สถานะ"
                  name="stage"
                  options={reviewStageOrder.map((stage) => ({ label: reviewStageLabels[stage], value: stage }))}
                  resets={["show", "registration", "payment"]}
                  value={selectedStage === "all" ? "" : selectedStage}
                />
                {isFiltered ? (
                  <Link className={`${buttonClass("ghost")} shrink-0`} href={`/admin/payments${suffix}`}>
                    ล้างตัวกรอง
                  </Link>
                ) : null}
              </div>
            </div>
            {data.cut && !selectedEvent ? <p className="mt-3 text-sm text-ink-subtle">แสดงผู้สมัคร {ROW_LIMIT} คนล่าสุด เลือกกิจกรรมเพื่อดูคนที่สมัครก่อนหน้านั้น</p> : null}
          </div>

          {visible.length ? (
            <>
              <div aria-hidden="true" className={`hidden gap-4 border-b border-line bg-canvas px-5 py-2 text-xs font-medium text-ink-subtle lg:grid ${columns}`}>
                <span>ผู้ชำระ</span>
                <span>รายการ</span>
                <span>ยอดเงิน / สลิป</span>
                <span />
              </div>
              <div className="divide-y divide-line">
                {visible.slice(0, show).map((row) => {
                  const match = row.payment ? matches?.get(row.payment.id) : undefined;
                  const checks = row.payment?.slip_file_id
                    ? slipChecks({ line: confirmedLine(row.payment), match, reference: row.payment.slip_transaction_ref ?? null, verification: row.payment.verification })
                    : [];
                  return (
                    <details className="group scroll-mt-24" id={row.anchor} key={row.anchor} open={isOpen(row)}>
                      <RowSummary canDecide={isFinance} checks={checks} row={row} showPurpose={selectedPurpose === "all"} />
                      <div className="border-t border-line bg-canvas p-3 sm:p-5">
                        <ReviewPanel canDecide={isFinance} checks={checks} isBypass={access.isBypass} match={match} row={row} today={today}>
                          {Object.entries(keep).map(([name, value]) => (value ? <input key={name} name={`keep-${name}`} type="hidden" value={value} /> : null))}
                        </ReviewPanel>
                      </div>
                    </details>
                  );
                })}
              </div>
              {visible.length > show ? (
                <div className="border-t border-line p-4 text-center">
                  <Link className={buttonSecondary} href={listHref({ show: show + SHOW_STEP })} scroll={false}>
                    แสดงอีก {Math.min(SHOW_STEP, visible.length - show).toLocaleString("th-TH")} รายการ
                  </Link>
                </div>
              ) : null}
            </>
          ) : (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-ink">
                {!isFiltered
                  ? "ยังไม่มีรายการที่ต้องชำระเงิน"
                  : q
                    ? "ไม่มีรายการที่ตรงกับคำค้นนี้"
                    : selectedStage === "awaiting_review"
                      ? "ไม่มีสลิปรอตรวจตอนนี้"
                      : selectedStage === "refund_due"
                        ? "ไม่มีเงินที่ต้องคืนตอนนี้"
                        : "ไม่มีรายการที่ตรงกับตัวกรองนี้"}
              </p>
              <Link className={`${isFiltered ? buttonSecondary : buttonPrimary} mt-4`} href={isFiltered ? `/admin/payments${suffix}` : `/admin/events${suffix}`}>
                {isFiltered ? "ดูทุกรายการ" : "ไปหน้ากิจกรรมออกรอบ"}
              </Link>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}
