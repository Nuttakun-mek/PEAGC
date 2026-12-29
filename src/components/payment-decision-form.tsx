"use client";

import { ChevronDown, X } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

import { type PaymentReviewProblem, updatePaymentReview } from "@/app/admin/payments/actions";
import { StatusBanner } from "@/components/status-banner";
import { DateField, DateTimeField } from "@/components/ui/date-fields";
import { buttonClass, fieldHint, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatBaht } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { NO_SLIP_REASON_MIN } from "@/lib/payments";

/** What usually is wrong with a slip, in the words the payer reads. */
const commonReasons = ["ไม่พบเงินเข้าบัญชีชมรม", "ยอดเงินไม่ตรงกับที่ต้องชำระ", "รูปสลิปไม่ชัด อ่านรายละเอียดไม่ได้", "สลิปนี้ไม่ใช่การโอนเข้าบัญชีชมรม"];

const otherLabels: Record<string, string> = { approved: "ได้รับเงินแล้ว รอคืน", pending: "กลับไปรอชำระ", refunded: "คืนเงินแล้ว", review: "กลับไปรอตรวจสลิป" };

/**
 * What the treasurer decides about one payment: accept or refuse, or, for money that has to go back
 * (`refund`), that it was given back. A refusal always carries a reason the payer can read. What
 * cannot be saved is said here and nothing typed is lost; the server checks everything again.
 */
export function PaymentDecisionForm({
  children,
  disabled,
  expected,
  payment,
  refund,
  today,
}: {
  /** Hidden fields: which payment, and the list to go back to. */
  children: React.ReactNode;
  disabled?: boolean;
  expected: number;
  /** null = money without a record yet, such as cash. `transferredAt`: Bangkok wall time "2026-12-30T10:15", or "". */
  payment: { amount: number; hasSlip: boolean; note: string; refundedOn?: string; status: string; transferredAt: string } | null;
  refund?: boolean;
  /** Bangkok date. */
  today: string;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [amount, setAmount] = useState(String(payment?.amount ?? expected));
  const [refusing, setRefusing] = useState(false);
  const [problem, setProblem] = useState<PaymentReviewProblem | null>(null);
  const [pending, startTransition] = useTransition();

  const hasSlip = Boolean(payment?.hasSlip);
  const mainStatus = refund ? "refunded" : "approved";
  const editing = payment?.status === mainStatus;
  const others = (refund ? ["approved", "review"] : [hasSlip ? "review" : "pending", "refunded"]).filter((status) => payment && status !== payment.status);

  const field = (name: string) => formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
  function refuse(answer: PaymentReviewProblem) {
    setProblem(answer);
    if (answer.field) field(answer.field)?.focus();
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const status = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    if (pending || !status) return;
    const formData = new FormData(event.currentTarget);
    formData.set("paymentStatus", status);
    const typed = (name: string) => String(formData.get(name) ?? "").trim();
    if (status === "approved" && !hasSlip && typed("note").length < NO_SLIP_REASON_MIN) {
      return refuse({ field: "note", message: `ยังไม่มีสลิป เขียนเหตุผลอย่างน้อย ${NO_SLIP_REASON_MIN} ตัวอักษรก่อนอนุมัติ เช่น รับเงินสดหน้างาน` });
    }
    if (status === "rejected" && !typed("reason")) return refuse({ field: "reason", message: "เลือกหรือพิมพ์เหตุผลสั้น ๆ ให้ผู้โอนรู้ว่าต้องแก้อะไร" });
    setProblem(null);
    startTransition(async () => {
      try {
        refuse(await updatePaymentReview(formData));
      } catch (error) {
        unstable_rethrow(error);
        setProblem({ message: "บันทึกไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ข้อมูลที่พิมพ์ยังอยู่" });
      }
    });
  }

  /** Links a field to its error, or else to its hint. */
  const described = (name: PaymentReviewProblem["field"], hint?: boolean) =>
    problem?.field === name ? { "aria-describedby": `${id}-${name}`, "aria-invalid": true } : hint ? { "aria-describedby": `${id}-${name}` } : {};
  const under = (name: PaymentReviewProblem["field"], hint?: string) =>
    problem?.field === name ? (
      <span className="mt-1.5 block text-sm font-medium text-danger" id={`${id}-${name}`} role="alert">
        {problem?.message}
      </span>
    ) : hint ? (
      <span className={fieldHint} id={`${id}-${name}`}>
        {hint}
      </span>
    ) : null;
  const button = (label: string, className: string, value: string, icon?: React.ReactNode) => (
    <button className={className} disabled={pending} type="submit" value={value}>
      {icon}
      {pending ? "กำลังบันทึก..." : label}
    </button>
  );

  return (
    <form className="rounded-xl border border-line bg-white p-4" onSubmit={submit} ref={formRef}>
      {children}
      <fieldset
        className="grid min-w-0 gap-4"
        disabled={disabled}
        onKeyDown={(event) => {
          // Enter in a field would press the first button (อนุมัติ); the person picks the outcome instead.
          if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
        }}
      >
        <legend className="sr-only">{refund ? "การคืนเงิน" : "ผลการตรวจ"}</legend>

        {refund ? (
          <DateField defaultValue={payment?.refundedOn ?? today} label="วันที่คืนเงิน" max={today} name="refundedOn" required />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={fieldLabel}>ยอดที่ได้รับ</span>
              <span className="relative mt-1.5 block max-w-44">
                <input
                  {...described("amount")}
                  className={`${fieldInputClass("md", { margin: false })} max-w-none pr-12 tabular-nums aria-invalid:border-danger`}
                  inputMode="decimal"
                  min="0"
                  name="amount"
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setProblem(null);
                  }}
                  required
                  step="0.01"
                  type="number"
                  value={amount}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">บาท</span>
              </span>
              {under("amount")}
            </label>
            <DateTimeField defaultValue={payment?.transferredAt} label="วันเวลาที่โอน" name="transferredAt" />
          </div>
        )}

        <label className="block">
          <span className={fieldLabel}>
            หมายเหตุของเจ้าหน้าที่ {hasSlip || refund ? null : <span className="text-ink-subtle">(ต้องกรอกถ้าอนุมัติโดยไม่มีสลิป)</span>}
          </span>
          <input
            {...described("note", true)}
            className={`${fieldInput} aria-invalid:border-danger`}
            defaultValue={payment?.note ?? ""}
            maxLength={500}
            name="note"
            onInput={() => setProblem(null)}
            placeholder={refund ? "เช่น โอนคืนบัญชีเดิม" : hasSlip ? "เช่น ตรวจในแอปธนาคารแล้ว" : "เช่น รับเงินสดหน้างาน"}
          />
          {under("note", "เก็บไว้ในประวัติการตรวจ ผู้โอนไม่เห็นข้อความนี้")}
        </label>

        {refusing ? (
          <div className="grid gap-3 rounded-lg border border-danger/20 bg-danger-bg p-3">
            <label className="block">
              <span className={fieldLabel}>เหตุผลที่แจ้งผู้โอน</span>
              <input {...described("reason", true)} autoFocus className={`${fieldInput} aria-invalid:border-danger`} maxLength={200} name="reason" onInput={() => setProblem(null)} />
              {under("reason", "ผู้โอนอ่านข้อความนี้ในหน้าของตัวเอง")}
            </label>
            <div aria-label="เหตุผลที่ใช้บ่อย" className="flex flex-wrap gap-2" role="group">
              {commonReasons.map((reason) => (
                <button
                  className={buttonClass("secondary", "sm")}
                  key={reason}
                  onClick={() => {
                    const input = field("reason");
                    if (input) input.value = reason;
                    setProblem(null);
                  }}
                  type="button"
                >
                  {reason}
                </button>
              ))}
            </div>
            <div className="grid gap-2 sm:flex">
              {button("ไม่อนุมัติและแจ้งเหตุผล", `${buttonClass("danger", "lg")} w-full sm:w-auto`, "rejected", <X aria-hidden="true" className="size-5" />)}
              <button className={`${buttonClass("ghost", "lg")} w-full sm:w-auto`} onClick={() => setRefusing(false)} type="button">
                กลับไปตรวจต่อ
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            {button(
              editing ? "บันทึกการแก้ไข" : refund ? "บันทึกว่าคืนเงินแล้ว" : Number(amount) > 0 ? `อนุมัติ ${formatBaht(amount)}` : "อนุมัติ",
              `${buttonClass("primary", "lg")} w-full sm:w-auto`,
              mainStatus,
              <appIcons.save aria-hidden="true" className="size-5" />,
            )}
            {payment && payment.status !== "rejected" && payment.status !== "refunded" ? (
              <button className={`${buttonClass("danger", "lg")} w-full sm:w-auto`} disabled={pending} onClick={() => setRefusing(true)} type="button">
                <X aria-hidden="true" className="size-5" />
                {refund ? "ไม่มีเงินเข้า ไม่ต้องคืน" : "ไม่อนุมัติ"}
              </button>
            ) : null}
          </div>
        )}

        {others.length ? (
          <details className="group/other rounded-lg border border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium text-ink-muted outline-none hover:bg-canvas focus-visible:ring-4 focus-visible:ring-brand-600/20 [&::-webkit-details-marker]:hidden">
              บันทึกเป็นสถานะอื่น
              <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition group-open/other:rotate-180" />
            </summary>
            <div className="flex flex-wrap gap-2 border-t border-line p-3">
              {others.map((status) => (
                <span key={status}>{button(otherLabels[status], buttonClass("secondary", "sm"), status)}</span>
              ))}
            </div>
          </details>
        ) : null}
      </fieldset>
      {problem && !problem.field ? (
        <StatusBanner className="mt-3" tone="error">
          {problem.message}
        </StatusBanner>
      ) : null}
    </form>
  );
}
