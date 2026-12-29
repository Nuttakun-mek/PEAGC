"use client";

import { Hh69DatePicker, Hh69TimePicker } from "@/components/hh69/pickers";
import { PaymentSlipInput } from "@/components/payment-slip-input";
import { fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { type EntrySlipField, PAYER_NAME_MAX, entrySlipFieldId } from "@/lib/entries/pay-fields";

/** Money can be sent at any hour, so all 24 are offered (lessons and tee times use fewer). */
const ALL_HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function FieldError({ field, message }: { field: EntrySlipField; message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1 text-sm font-medium text-danger" id={`${entrySlipFieldId(field)}-error`} role="alert">
      {message}
    </p>
  );
}

/**
 * The slip part of a form for people without an account: the slip, whose account paid, and when.
 * The posted names are the `EntrySlipField`s; the server checks them with `checkEntrySlip`.
 *
 * For the form around it:
 *  - every field sits in a block with id `entrySlipFieldId(field)` ("entry-field-slip"), whose
 *    first control is the one to focus when that field is wrong;
 *  - the picker cancels the form's submit event while a photo is still being shrunk and while the
 *    phone is offline (it says why), so an `onSubmit` handler must stop when
 *    `event.defaultPrevented` is already true;
 *  - keep it mounted (hidden) between steps: a browser never gives a chosen file back.
 */
export function EntrySlipFields({
  disabled,
  errors = {},
  onChange,
  onFile,
  required = true,
  today,
  values,
}: {
  disabled?: boolean;
  errors?: Partial<Record<EntrySlipField, string>>;
  onChange: (field: Exclude<EntrySlipField, "slip">, value: string) => void;
  onFile?: (hasFile: boolean) => void;
  /** false = the slip is not asked for (the event is full), only taken from whoever has paid already. */
  required?: boolean;
  /** Bangkok date "2026-12-30"; nothing later can be picked. */
  today: string;
  values: { payerName: string; transferredDate: string; transferredTime: string };
}) {
  const payerId = entrySlipFieldId("payerName");
  const mark = required ? (
    <span aria-hidden="true" className="text-danger">
      {" "}
      *
    </span>
  ) : null;
  // The pickers' own "invalid" also blocks the browser's submit until it is cleared; only colour the box here.
  const wrongBox = "[&_button[aria-haspopup=dialog]]:border-danger";

  return (
    <div className="space-y-4">
      <div className={errors.slip ? "[&_[role=group]>div]:border-danger" : ""} id={entrySlipFieldId("slip")}>
        <PaymentSlipInput
          disabled={disabled}
          hint="ภาพหน้าจอสลิปจากแอปธนาคาร ให้เห็น QR บนสลิปครบทั้งช่อง (PDF ไม่เกิน 4 MB)"
          name="slip"
          onFile={onFile}
          required={required}
          withoutAccount
        />
        <FieldError field="slip" message={errors.slip} />
      </div>

      <div id={payerId}>
        <label className={fieldLabel} htmlFor={`${payerId}-input`}>
          ชื่อบัญชีที่โอน
          {mark}
        </label>
        <input
          aria-describedby={`${errors.payerName ? `${payerId}-error ` : ""}${payerId}-hint`}
          aria-invalid={errors.payerName ? true : undefined}
          aria-required={required}
          autoComplete="off"
          className={`${fieldInputClass("md")} aria-invalid:border-danger`}
          disabled={disabled}
          id={`${payerId}-input`}
          maxLength={PAYER_NAME_MAX}
          name="payerName"
          onChange={(event) => onChange("payerName", event.target.value)}
          type="text"
          value={values.payerName}
        />
        <FieldError field="payerName" message={errors.payerName} />
        <span className={fieldHint} id={`${payerId}-hint`}>
          ชื่อเจ้าของบัญชีตามที่เห็นบนสลิป ถ้าคนอื่นโอนให้ ใส่ชื่อของคนที่โอน
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3 sm:max-w-md">
        <div className={errors.transferredDate ? wrongBox : ""} id={entrySlipFieldId("transferredDate")}>
          <span className={fieldLabel}>
            วันที่โอน
            {mark}
          </span>
          <div className="mt-1.5">
            <Hh69DatePicker aria-label="วันที่โอน" disabled={disabled} max={today} name="transferredDate" onChange={(value) => onChange("transferredDate", value)} short value={values.transferredDate} />
          </div>
          <FieldError field="transferredDate" message={errors.transferredDate} />
        </div>
        <div className={errors.transferredTime ? wrongBox : ""} id={entrySlipFieldId("transferredTime")}>
          <span className={fieldLabel}>
            เวลาที่โอน
            {mark}
          </span>
          <div className="mt-1.5">
            <Hh69TimePicker anyMinute aria-label="เวลาที่โอน" disabled={disabled} hours={ALL_HOURS} name="transferredTime" onChange={(value) => onChange("transferredTime", value)} value={values.transferredTime} />
          </div>
          <FieldError field="transferredTime" message={errors.transferredTime} />
        </div>
      </div>
      <p className={`${fieldHint} -mt-2`}>วันและเวลาตามที่พิมพ์บนสลิป ช่วยให้เหรัญญิกหาเงินที่โอนเจอเร็วขึ้น</p>
    </div>
  );
}
