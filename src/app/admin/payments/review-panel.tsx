import Link from "next/link";
import { AlertTriangle, Check, CircleDashed } from "lucide-react";

import { PaymentDecisionForm } from "@/components/payment-decision-form";
import { PaymentsSlipPreview } from "@/components/payments-slip-preview";
import { MoreSettings } from "@/components/ui/more-settings";
import { QrCode } from "@/components/ui/qr-code";
import { StatusBadge } from "@/components/ui/status-badge";
import { card } from "@/components/ui/styles";
import { formatBaht, formatPhone, formatThaiDate, formatThaiDateTime, orUnset, phoneHref } from "@/lib/display";
import { registrationStatusLabels } from "@/lib/events/pairing";
import { toBangkokInputValue } from "@/lib/lessons/booking";
import { paymentRecordStatusLabels } from "@/lib/payments";
import type { PaymentRecord, ReviewRow } from "@/lib/payments/review-rows";
import type { SlipCheck } from "@/lib/payments/slip-checks";
import type { PaymentMatch } from "@/lib/payments/statement-match";
import { readVerification } from "@/lib/payments/verification";

const link = "font-semibold text-brand-600 underline-offset-2 hover:underline";

/** What the checks found, each with its own sign: passed, look closer, cannot be told. */
function CheckList({ checks }: { checks: SlipCheck[] }) {
  return (
    <ul className="grid gap-2.5 text-sm">
      {checks.map((check) => {
        const Icon = check.ok ? Check : check.ok === false ? AlertTriangle : CircleDashed;
        return (
          <li className="flex gap-2" key={check.text}>
            <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${check.ok ? "text-success" : check.ok === false ? "text-warning" : "text-ink-subtle"}`} />
            <div className="min-w-0">
              <p className={check.ok === null ? "text-ink-muted" : "font-medium text-ink"}>
                <span className="sr-only">{check.ok ? "ผ่าน: " : check.ok === false ? "ต้องดู: " : "บอกไม่ได้: "}</span>
                {check.text}
              </p>
              {check.detail ? <p className="break-words text-ink-muted">{check.detail}</p> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Slip({ canDecide, isBypass, payment }: { canDecide: boolean; isBypass: boolean; payment: PaymentRecord | null }) {
  // Without a finance role the database shows no payments, so nothing is known about a slip here.
  if (!canDecide) return <p className="rounded-lg border border-dashed border-line bg-white p-4 text-sm text-ink-muted">บัญชีนี้ดูสลิปไม่ได้</p>;
  if (payment?.files?.deleted_at) {
    return <p className="rounded-lg border border-dashed border-line bg-white p-4 text-sm text-ink-muted">ลบรูปสลิปแล้วตามระยะเวลาเก็บข้อมูลของชมรม รายการชำระเงินยังอยู่ครบ</p>;
  }
  if (!payment?.slip_file_id) {
    return (
      <div className="rounded-lg border border-dashed border-warning/40 bg-warning-bg p-4 text-sm text-warning">
        <p className="font-semibold">ยังไม่มีสลิป</p>
        <p className="mt-1">ถ้ารับเงินทางอื่น เช่น เงินสดหน้างาน อนุมัติได้ แต่ต้องเขียนเหตุผลในช่องหมายเหตุ</p>
      </div>
    );
  }
  if (isBypass) {
    return <p className="flex min-h-40 items-center justify-center rounded-lg border border-dashed border-line bg-white p-4 text-center text-sm text-ink-muted">โหมดทดลอง: ไม่มีรูปสลิปจริง</p>;
  }
  return <PaymentsSlipPreview href={`/admin/payments/proof/${payment.slip_file_id}`} mimeType={payment.files?.mime_type} path={payment.files?.object_path} />;
}

function Fact({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

/** One payment opened: the slip, what the checks found, and the decision. */
export function ReviewPanel({
  canDecide,
  checks,
  children,
  isBypass,
  match,
  row,
  today,
}: {
  canDecide: boolean;
  checks: SlipCheck[];
  /** Hidden fields of the decision form: the list to go back to. */
  children: React.ReactNode;
  isBypass: boolean;
  match: PaymentMatch | undefined;
  row: ReviewRow;
  today: string;
}) {
  if (row.stage === "not_required") {
    return <p className="rounded-lg bg-info-bg px-4 py-3 text-sm text-info">กิจกรรมนี้ไม่มีค่าใช้จ่าย ไม่ต้องตรวจการชำระเงิน</p>;
  }

  const { payment } = row;
  const { qr, refund, rejection } = readVerification(payment?.verification);
  const recorded = Number(payment?.amount ?? row.expected);
  const tel = phoneHref(row.phone);
  const settled = row.stage === "approved" || row.stage === "refunded";
  const bypass = isBypass ? "?bypass=admin" : "";

  const form = (
    <PaymentDecisionForm
      disabled={isBypass}
      expected={row.expected}
      key={`${payment?.id ?? "new"}:${payment?.status ?? ""}`}
      payment={
        payment && {
          amount: recorded,
          hasSlip: Boolean(payment.slip_file_id),
          note: payment.note ?? "",
          refundedOn: refund?.refunded_on,
          status: payment.status,
          transferredAt: toBangkokInputValue(payment.transferred_at),
        }
      }
      refund={row.stage === "refund_due" || row.stage === "refunded"}
      today={today}
    >
      {row.registration ? <input name="registrationId" type="hidden" value={row.registration.id} /> : null}
      {payment ? <input name="paymentId" type="hidden" value={payment.id} /> : null}
      {children}
    </PaymentDecisionForm>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="min-w-0">
        <h3 className="mb-2 text-sm font-semibold text-ink">สลิปโอนเงิน</h3>
        <Slip canDecide={canDecide} isBypass={isBypass} payment={payment} />
      </div>

      <div className="grid min-w-0 content-start gap-4">
        {row.refundCause ? (
          <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning-bg px-4 py-3 text-sm text-warning">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-semibold">ต้องคืนเงิน: {row.refundCause}</span>
              <span className="block">โอนคืนผู้โอน แล้วบันทึกวันที่คืนด้านล่าง ผู้สมัครจะเห็นว่าคืนเงินแล้ว</span>
            </span>
          </p>
        ) : null}

        {payment?.slip_file_id ? (
          <div className={card}>
            <h3 className="mb-3 text-sm font-semibold text-ink">ผลการตรวจสลิป</h3>
            <CheckList checks={checks} />
            {canDecide && !settled ? (
              <Link className={`${link} mt-3 inline-flex min-h-11 items-center text-sm sm:min-h-0`} href={`/admin/payments/statement${bypass}${match?.state === "sure" || match?.state === "choose" ? `#pair-${payment.id}` : ""}`}>
                {match?.state === "sure" || match?.state === "choose" ? "ดูเงินเข้าที่ตรงกัน" : "นำเข้ารายการเดินบัญชี"}
              </Link>
            ) : null}
          </div>
        ) : null}

        {qr?.state === "read" && qr.payload && !settled ? (
          <div className={`${card} flex flex-col gap-4 sm:flex-row sm:items-center`}>
            <QrCode className="shrink-0 self-center" label="คิวอาร์บนสลิปใบนี้" size={160} value={qr.payload} />
            <div className="min-w-0 text-sm">
              <h3 className="font-semibold text-ink">สแกนด้วยแอปธนาคารเพื่อดูรายการจริง</h3>
              <p className="mt-1 text-ink-muted">แอปจะแสดงยอดเงิน เวลา และบัญชีที่รับจริง เทียบกับสลิปก่อนอนุมัติ</p>
              <p className="mt-1 text-ink-subtle">ธนาคารตอบได้ราว 7–60 วันหลังโอน แล้วแต่ธนาคาร ถ้าเปิดหน้านี้ในมือถือ ให้จับภาพหน้าจอแล้วเปิดรูปในแอปธนาคาร</p>
            </div>
          </div>
        ) : null}

        <div className={card}>
          <p className="text-sm text-ink-muted">ยอดที่ต้องได้รับ</p>
          <p className="text-h2 font-semibold tabular-nums text-ink">{formatBaht(row.expected)}</p>
          {recorded === row.expected ? null : (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-warning">
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              บันทึกไว้ {formatBaht(recorded)} {recorded > row.expected ? "เกิน" : "ขาด"} {formatBaht(Math.abs(recorded - row.expected))}
            </p>
          )}
          <dl className="mt-3 grid gap-x-6 gap-y-2 border-t border-line pt-3 text-sm sm:grid-cols-2">
            {canDecide ? (
              <Fact label="การชำระเงิน">
                {payment ? (
                  <StatusBadge kind="payment" status={payment.status}>
                    {paymentRecordStatusLabels[payment.status] ?? payment.status}
                  </StatusBadge>
                ) : (
                  "ยังไม่มีรายการ"
                )}
              </Fact>
            ) : null}
            {row.registration ? (
              <Fact label="ผู้สมัคร">
                <StatusBadge kind="registration" status={row.registration.status}>
                  {registrationStatusLabels[row.registration.status] ?? row.registration.status}
                </StatusBadge>
              </Fact>
            ) : null}
            {payment ? <Fact label="โอนเมื่อ">{formatThaiDateTime(payment.transferred_at)}</Fact> : null}
            {payment?.payer_name ? <Fact label="ชื่อบัญชีที่โอน">{payment.payer_name}</Fact> : null}
            <Fact label={payment ? "ส่งเมื่อ" : "สมัครเมื่อ"}>{formatThaiDateTime(row.createdAt)}</Fact>
            <Fact label="โทร">
              {tel ? (
                <a className={link} href={tel}>
                  {formatPhone(row.phone)}
                </a>
              ) : (
                orUnset(row.phone)
              )}
            </Fact>
            {row.email ? <Fact label="อีเมล">{row.email}</Fact> : null}
            {rejection ? <Fact label="เหตุผลที่แจ้งผู้โอน">{rejection.reason}</Fact> : null}
            {refund ? <Fact label="คืนเงินเมื่อ">{formatThaiDate(refund.refunded_on)}</Fact> : null}
            {payment?.receipt_no && settled ? (
              <Fact label="ใบเสร็จ">
                <Link className={`${link} tabular-nums`} href={isBypass ? "/receipts/sample?bypass=admin" : `/receipts/${payment.id}`} target="_blank">
                  {payment.receipt_no}
                </Link>
              </Fact>
            ) : null}
          </dl>
        </div>

        {!canDecide ? null : settled ? (
          <MoreSettings hint="ยอด วันเวลา หรือสถานะ" title="แก้ไขผลการตรวจ">
            {form}
          </MoreSettings>
        ) : (
          form
        )}
      </div>
    </div>
  );
}
