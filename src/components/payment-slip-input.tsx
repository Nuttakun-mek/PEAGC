"use client";

import { ImageCaptureInput } from "@/components/image-capture-input";
import type { SlipPathCategory } from "@/lib/files/direct-upload";

/**
 * Transfer slip picker for any payment form: "เลือกรูปหรือ PDF" (gallery / bank-app screenshot)
 * or "ถ่ายรูป" (rear camera). Photos are shrunk to 1600px JPEG 0.85 before the form is sent,
 * PDFs are kept as they are (up to 10 MB: files over 1 MB go straight to storage and the form
 * sends `${name}Upload` instead). The server checks the file again (storePaymentSlip, with
 * `readUploadSource(formData, name)` in the action).
 */
export function PaymentSlipInput({
  disabled,
  hint,
  label = "สลิปโอนเงิน",
  name = "slip",
  purpose,
  required,
}: {
  disabled?: boolean;
  hint?: string;
  label?: string;
  name?: string;
  /** What is being paid for; names the storage folder of a big slip. */
  purpose?: SlipPathCategory;
  required?: boolean;
}) {
  return (
    <ImageCaptureInput
      allowPdf
      camera
      disabled={disabled}
      hint={hint}
      label={label}
      name={name}
      preset="slip"
      required={required}
      uploadPurpose={purpose}
    />
  );
}
