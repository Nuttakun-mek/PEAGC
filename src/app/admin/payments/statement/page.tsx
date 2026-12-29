import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PaymentStatementImport } from "@/components/payment-statement-import";
import { LoadErrorBanner, StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonSecondary, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { formatBaht, formatThaiDate, formatThaiDateTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { paymentRecordStatusLabels } from "@/lib/payments";
import { decisionProblems, financeRoles } from "@/lib/payments/decision";
import { paymentItemTitle } from "@/lib/payments/labels";
import { statementLineWhen } from "@/lib/payments/slip-checks";
import { type StatementPayment, loadConfirmedPairs, loadStatement, toMatchLine } from "@/lib/payments/statement-load";
import type { MatchLine, MatchReason } from "@/lib/payments/statement-match";
import { collectLoadErrors } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { confirmMatch, confirmMatches, deleteStatement, undoMatch } from "./actions";
import { sampleConfirmed, sampleStatement } from "./sample";

type PageProps = { searchParams: Promise<{ bypass?: string; status?: string }> };

/** Reading a year of lines and confirming a whole event in one press take longer than a page view. */
export const maxDuration = 60;

const reasonLabels: Record<MatchReason, string> = { name: "ชื่อตรงกัน", reference: "เลขอ้างอิงตรงกัน", time: "เวลาตรงกัน" };
const LEFTOVER_SHOWN = 100;
const count = (value: number) => value.toLocaleString("th-TH");
const link = "font-semibold text-brand-600 underline-offset-2 hover:underline";

const problems: Record<string, string> = {
  ...decisionProblems,
  "delete-failed": "ลบไฟล์ไม่สำเร็จ ลองอีกครั้ง",
  "import-in-use": "ลบไม่ได้ เพราะมีเงินเข้าในไฟล์นี้ที่ยืนยันกับสลิปแล้ว ยกเลิกการจับคู่ก่อน",
  "line-taken": "จับคู่ไม่ได้ เงินเข้ารายการนี้ถูกใช้ไปแล้ว หรือยอดไม่เท่ากับสลิป ดูรายการล่าสุดด้านล่าง",
};

/** What the last press did. Two keys carry numbers: "imported-12", "confirmed-5-1". */
function resultOf(status = ""): { text: string; tone: "error" | "success" | "warning" } | null {
  if (status in problems) return { text: problems[status], tone: "error" };
  if (status === "import-deleted") return { text: "ลบไฟล์นี้และเงินเข้าในไฟล์แล้ว", tone: "success" };
  if (status === "unmatched") return { text: "ยกเลิกการจับคู่แล้ว สลิปที่อนุมัติจากคู่นี้กลับไปรอตรวจ", tone: "success" };
  const [, key, first, rest = "0"] = /^(imported|confirmed)-(\d+)(?:-(\d+))?$/.exec(status) ?? [];
  if (key === "imported") return { text: first === "0" ? "นำเข้าแล้ว ไม่มีเงินเข้ารายการใหม่" : `นำเข้าแล้ว มีเงินเข้ารายการใหม่ ${count(Number(first))} รายการ`, tone: "success" };
  if (key !== "confirmed") return null;
  const changed = rest === "0" ? "" : ` อีก ${count(Number(rest))} ใบเปลี่ยนไประหว่างนั้น ดูรายการล่าสุดด้านล่าง`;
  return { text: `ยืนยันแล้ว ${count(Number(first))} ใบ${changed}`, tone: changed ? "warning" : "success" };
}

type PaymentSide = Pick<StatementPayment, "description" | "event_registrations" | "id" | "members" | "payer_name" | "purpose" | "status" | "transferred_at">;

/** The slip half of a pair; the name opens it on the payments page. */
function SlipSide({ payment }: { payment: PaymentSide }) {
  const registration = payment.event_registrations;
  const name = payment.members?.full_name ?? registration?.guest_name ?? "ผู้โอน";
  const target = registration ? `registration=${registration.id}#registration-${registration.id}` : `payment=${payment.id}#payment-${payment.id}`;
  return (
    <div className="min-w-0 text-sm">
      <p className="text-xs font-medium text-ink-subtle">สลิป</p>
      <p className="flex flex-wrap items-center gap-2">
        <Link className={`${link} text-base`} href={`/admin/payments?${target}`}>
          {name}
        </Link>
        {payment.status === "review" ? null : (
          <StatusBadge kind="payment" status={payment.status}>
            {paymentRecordStatusLabels[payment.status] ?? payment.status}
          </StatusBadge>
        )}
      </p>
      <p className="text-ink-muted">{paymentItemTitle(payment.purpose, { description: payment.description, eventName: registration?.events?.name })}</p>
      <p className="text-ink">
        โอน {formatThaiDateTime(payment.transferred_at)}
        {payment.payer_name && payment.payer_name !== name ? ` · บัญชี ${payment.payer_name}` : ""}
      </p>
    </div>
  );
}

function LineSide({ line, reasons = [] }: { line: MatchLine; reasons?: MatchReason[] }) {
  return (
    <div className="min-w-0 text-sm">
      <p className="text-xs font-medium text-ink-subtle">เงินเข้า</p>
      <p className="text-base font-semibold tabular-nums text-ink">
        {formatBaht(line.amount)} <span className="text-sm font-normal">· {statementLineWhen(line)}</span>
      </p>
      <p className="break-words text-ink-muted">{[line.counterparty, line.description, line.reference].filter(Boolean).join(" · ") || "ไม่มีรายละเอียด"}</p>
      {reasons.length ? (
        <p className="mt-1.5 flex flex-wrap gap-1.5">
          {reasons.map((reason) => (
            <StatusBadge key={reason} tone="success">
              {reasonLabels[reason]}
            </StatusBadge>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function ConfirmButton({ children, disabled, lineId, paymentId }: { children: React.ReactNode; disabled: boolean; lineId: string; paymentId: string }) {
  return (
    <form action={confirmMatch}>
      <input name="lineId" type="hidden" value={lineId} />
      <input name="paymentId" type="hidden" value={paymentId} />
      <SubmitButton className={`${buttonClass("secondary", "sm")} w-full lg:w-auto`} disabled={disabled} pendingText="กำลังยืนยัน...">
        {children}
      </SubmitButton>
    </form>
  );
}

function Section({ action, children, id, note, title, total }: { action?: React.ReactNode; children: React.ReactNode; id: string; note: string; title: string; total: number }) {
  if (!total) return null;
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl border border-line bg-white shadow-card">
      <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h2 className="text-h3 font-semibold text-ink" id={`${id}-title`}>
            {title} <span className="tabular-nums">{count(total)}</span> ใบ
          </h2>
          <p className="mt-1 text-sm text-ink-muted">{note}</p>
        </div>
        {action}
      </div>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

/** What is looked at now and then, closed until somebody needs it. */
function Folded({ children, hint, title, total }: { children: React.ReactNode; hint: string; title: string; total: number }) {
  if (!total) return null;
  return (
    <details className="group rounded-xl border border-line bg-white shadow-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 sm:px-5 [&::-webkit-details-marker]:hidden">
        <h2 className="min-w-0 text-base font-semibold text-ink">
          {title} <span className="tabular-nums">{count(total)}</span> รายการ <span className="block text-sm font-normal text-ink-subtle">{hint}</span>
        </h2>
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-ink-subtle transition group-open:rotate-180" />
      </summary>
      <ul className="divide-y divide-line border-t border-line">{children}</ul>
    </details>
  );
}

const rowClass = "grid gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem] lg:items-center lg:gap-6";

/** Slips against the club's bank statement: what fits is confirmed in one press, the rest is decided by a person. */
export default async function BankStatementPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: "/admin/payments/statement", requiredRole: "admin", searchParams: params });
  await requireAdminArea("payments", access);
  const { isBypass } = access;
  const suffix = isBypass ? "?bypass=admin" : "";
  const isFinance = isBypass || (await getSessionRoleKeys(access.clubId)).some((role) => financeRoles.includes(role));

  const header = (
    <PageHeader
      actions={
        <Link className={buttonSecondary} href={`/admin/payments${suffix}`}>
          กลับไปตรวจสลิป
        </Link>
      }
      description="นำเข้าไฟล์จากธนาคาร แล้วเทียบเงินที่เข้าจริงกับสลิปที่ส่งมา"
      title="รายการเดินบัญชี"
    />
  );
  if (!isFinance || (!isBypass && !access.clubId)) {
    return (
      <main className="min-h-screen px-4 py-6 text-ink">
        <section className="mx-auto grid w-full max-w-5xl gap-5">
          {header}
          <StatusBanner tone="info">บัญชีนี้ดูรายการเดินบัญชีไม่ได้ ผู้ดูแลระบบหรือเจ้าหน้าที่การเงินเป็นผู้ตรวจ</StatusBanner>
        </section>
      </main>
    );
  }

  const supabase = isBypass ? null : await createClient();
  const [statement, confirmed] =
    supabase && access.clubId
      ? await Promise.all([loadStatement(supabase, access.clubId), loadConfirmedPairs(supabase, access.clubId)])
      : [sampleStatement, { error: null, pairs: sampleConfirmed }];
  const loadError = collectLoadErrors("admin.payments.statement", [
    { error: statement.error, label: "รายการเดินบัญชีและสลิป" },
    { error: confirmed.error, label: "คู่ที่ยืนยันแล้ว" },
  ]);

  const { files, leftover, matches, payments } = statement;
  const sure = payments.flatMap((payment) => {
    const match = matches.get(payment.id);
    return match?.state === "sure" ? [{ match, payment }] : [];
  });
  // Money that was given back is settled; the rest needs a pair of eyes, also when it is approved already.
  const open = payments.filter((payment) => payment.status !== "refunded");
  const choose = open.flatMap((payment) => {
    const match = matches.get(payment.id);
    return match?.state === "choose" ? [{ match, payment }] : [];
  });
  const missing = open.filter((payment) => matches.get(payment.id)?.state === "missing");
  const uncovered = open.filter((payment) => payment.status === "review" && matches.get(payment.id)?.state === "not-covered").flatMap((payment) => payment.transferred_at ?? []).sort();
  const approvedBefore = sure.filter(({ payment }) => payment.status !== "review").length;
  const result = resultOf(params.status);

  return (
    <main className="min-h-screen px-4 py-6 text-ink">
      <section className="mx-auto grid w-full max-w-5xl gap-5">
        {header}
        {result ? (
          <StatusBanner floating tone={result.tone}>
            {result.text}
          </StatusBanner>
        ) : null}
        <LoadErrorBanner className="" error={loadError} />
        {isBypass ? <StatusBanner tone="warning">โหมดทดลอง: แสดงข้อมูลตัวอย่าง กดบันทึกไม่ได้</StatusBanner> : null}

        <section aria-labelledby="import-title" className={card}>
          <h2 className="text-h3 font-semibold text-ink" id="import-title">
            นำเข้าไฟล์จากธนาคาร
          </h2>
          <p className="mb-4 mt-1 text-sm text-ink-muted">
            {uncovered.length
              ? `มีสลิปรอตรวจ ${count(uncovered.length)} ใบที่ยังไม่มีรายการเดินบัญชี ดาวน์โหลดตั้งแต่ ${formatThaiDate(uncovered[0])} ถึงตอนนี้แล้วนำเข้า`
              : files.length
                ? `นำเข้าล่าสุด ${formatThaiDateTime(files[0].created_at)} ครอบคลุมถึง ${formatThaiDate(files[0].date_to)}`
                : "ดาวน์โหลดรายการเดินบัญชีของบัญชีชมรมเป็น CSV หรือ Excel แล้วเลือกไฟล์นั้น"}
          </p>
          <PaymentStatementImport disabled={isBypass} />
        </section>

        <Section
          action={
            <form action={confirmMatches} className="shrink-0">
              {sure.map(({ match, payment }) => (
                <input key={payment.id} name="pair" type="hidden" value={`${payment.id}:${match.line.id}`} />
              ))}
              <SubmitButton className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} disabled={isBypass} pendingText="กำลังยืนยัน...">
                <appIcons.save aria-hidden="true" className="size-5" />
                ยืนยันที่ตรงกันทั้งหมด ({count(sure.length)})
              </SubmitButton>
            </form>
          }
          id="sure"
          note={`เงินเข้ารายการเดียวตรงกับสลิปใบเดียว ยืนยันแล้วสลิปจะได้รับการอนุมัติ${approvedBefore ? ` (${count(approvedBefore)} ใบอนุมัติไปแล้ว จะบันทึกแค่ว่าพบเงินเข้า)` : ""}`}
          title="ตรงกัน"
          total={sure.length}
        >
          {sure.map(({ match, payment }) => (
            <li className={`${rowClass} scroll-mt-24`} id={`pair-${payment.id}`} key={payment.id}>
              <SlipSide payment={payment} />
              <LineSide line={match.line} reasons={match.reasons} />
              <ConfirmButton disabled={isBypass} lineId={match.line.id} paymentId={payment.id}>
                ยืนยันคู่นี้
              </ConfirmButton>
            </li>
          ))}
        </Section>

        <Section id="choose" note="ยอดเท่ากันแต่ระบบบอกไม่ได้แน่ ดูสลิปแล้วเลือกเงินเข้าที่ใช่" title="มีหลายรายการที่เข้าได้" total={choose.length}>
          {choose.map(({ match, payment }) => (
            <li className="grid scroll-mt-24 gap-3 p-4 sm:px-5" id={`pair-${payment.id}`} key={payment.id}>
              <SlipSide payment={payment} />
              <p className="text-sm text-ink-muted">{match.tied ? "เงินเข้าเหล่านี้เข้ากับสลิปใบนี้ได้ทั้งหมด หรือเข้ากับสลิปใบอื่นด้วย" : "ยอดเดียวกันในช่วงใกล้ ๆ แต่เวลาหรือชื่อไม่ตรงพอ"}</p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {match.lines.map((line) => (
                  <li className="grid content-between gap-3 rounded-lg border border-line p-3" key={line.id}>
                    <LineSide line={line} />
                    <ConfirmButton disabled={isBypass} lineId={line.id} paymentId={payment.id}>
                      ใช่รายการนี้
                    </ConfirmButton>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </Section>

        <Section id="missing" note="นำเข้าไฟล์ของวันนั้นแล้ว แต่ไม่มีเงินยอดนี้เข้ามา ตรวจสลิปกับแอปธนาคาร หรือถามผู้โอน" title="ไม่พบในรายการเดินบัญชี" total={missing.length}>
          {missing.map((payment) => (
            <li className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5" key={payment.id}>
              <SlipSide payment={payment} />
              <p className="text-base font-semibold tabular-nums text-ink">{formatBaht(payment.amount)}</p>
            </li>
          ))}
        </Section>

        {files.length && !sure.length && !choose.length && !missing.length ? (
          <p className={`${card} text-center text-sm text-ink-muted`}>{uncovered.length ? "ไฟล์ที่นำเข้าแล้วยังไม่ครอบคลุมวันที่โอนของสลิปที่รอตรวจ" : "ไม่มีสลิปที่รอเทียบกับเงินเข้าแล้ว"}</p>
        ) : null}

        <Folded
          hint={`นำเข้ามาเกิน 90 วันแล้วยังไม่ได้จับคู่ จะถูกลบตอนนำเข้าไฟล์ครั้งถัดไป${leftover.length > LEFTOVER_SHOWN ? ` · แสดง ${LEFTOVER_SHOWN} รายการล่าสุด` : ""}`}
          title="เงินเข้าที่ยังไม่ได้จับคู่"
          total={leftover.length}
        >
          {leftover.slice(0, LEFTOVER_SHOWN).map((line) => (
            <li className="p-4 sm:px-5" key={line.id}>
              <LineSide line={line} />
            </li>
          ))}
        </Folded>

        <Folded hint="ยกเลิกได้ถ้าจับคู่ผิด" title="ยืนยันแล้วล่าสุด" total={confirmed.pairs.length}>
          {confirmed.pairs.map((pair) => (
            <li className={rowClass} key={pair.id}>
              {pair.payment_records ? <SlipSide payment={pair.payment_records} /> : null}
              <LineSide line={toMatchLine(pair)} />
              <form action={undoMatch}>
                <input name="lineId" type="hidden" value={pair.id} />
                <ConfirmSubmitButton
                  className={`${buttonClass("danger", "sm")} w-full lg:w-auto`}
                  confirmLabel="ยกเลิกการจับคู่"
                  disabled={isBypass}
                  message="ถ้าสลิปนี้อนุมัติจากการจับคู่ สลิปจะกลับไปรอตรวจ และเงินเข้ารายการนี้จะว่างให้จับคู่ใหม่"
                  title="ยกเลิกการจับคู่นี้"
                >
                  ยกเลิกการจับคู่
                </ConfirmSubmitButton>
              </form>
            </li>
          ))}
        </Folded>

        <Folded hint="ลบได้ถ้ายังไม่มีเงินเข้าในไฟล์ที่ยืนยันกับสลิป" title="ไฟล์ที่นำเข้า" total={files.length}>
          {files.map((file) => (
            <li className="flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-5" key={file.id}>
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {formatThaiDate(file.date_from)} ถึง {formatThaiDate(file.date_to)}
                </p>
                <p className="text-ink-muted">
                  เงินเข้า <span className="tabular-nums">{count(file.line_count)}</span> รายการ ใหม่ <span className="tabular-nums">{count(file.new_count)}</span> · นำเข้าเมื่อ {formatThaiDateTime(file.created_at)}
                </p>
                {file.file_name ? <p className="break-all text-ink-subtle">{file.file_name}</p> : null}
              </div>
              <form action={deleteStatement} className="shrink-0">
                <input name="importId" type="hidden" value={file.id} />
                <ConfirmSubmitButton className={buttonClass("danger", "sm")} confirmLabel="ลบไฟล์" disabled={isBypass} message="เงินเข้าทุกรายการจากไฟล์นี้จะหายไปจากหน้านี้ นำเข้าไฟล์เดิมใหม่ได้ภายหลัง" title="ลบไฟล์ที่นำเข้า">
                  <appIcons.delete aria-hidden="true" className="size-4" />
                  ลบไฟล์
                </ConfirmSubmitButton>
              </form>
            </li>
          ))}
        </Folded>
      </section>
    </main>
  );
}
