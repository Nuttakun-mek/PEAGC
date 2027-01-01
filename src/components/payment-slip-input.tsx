"use client";

import { useEffect, useRef } from "react";

import { ImageCaptureInput } from "@/components/image-capture-input";
import type { SlipPathCategory } from "@/lib/files/direct-upload";

/**
 * Transfer slip picker for any payment form: "เลือกรูปหรือ PDF" (gallery / bank-app screenshot)
 * or "ถ่ายรูป" (rear camera). Photos are shrunk to 1600px JPEG 0.85 before the form is sent,
 * PDFs are kept as they are (up to 10 MB: files over 1 MB go straight to storage and the form
 * sends `${name}Upload` instead). The server checks the file again (storePaymentSlip, with
 * `readUploadSource(formData, name)` in the action).
 *
 * `withoutAccount`: for people who are not signed in. Uploading straight to storage needs an
 * account, so the file travels inside the form and a PDF may be 4 MB at most; the picker says so
 * before sending.
 */
export function PaymentSlipInput({
  disabled,
  hint,
  label = "สลิปโอนเงิน",
  name = "slip",
  onFile,
  purpose,
  required,
  withoutAccount = false,
}: {
  disabled?: boolean;
  hint?: string;
  label?: string;
  name?: string;
  /** Told when a file is ready to send, and when it is taken out again. */
  onFile?: (hasFile: boolean) => void;
  /** What is being paid for; names the storage folder of a big slip. */
  purpose?: SlipPathCategory;
  required?: boolean;
  withoutAccount?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onFileRef = useRef(onFile);
  useEffect(() => {
    onFileRef.current = onFile;
  }, [onFile]);

  // The shared picker fills its file input itself (after shrinking the photo), which fires no
  // event. Its preview and progress bar do change the page, so look at the input after each change.
  const watch = Boolean(onFile);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !watch) return;
    let last = false;
    const look = () => {
      const input = root.querySelector<HTMLInputElement>(`input[type="file"][name="${name}"]`);
      const ticket = root.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}Upload"]`);
      const has = Boolean(input?.files?.length || ticket?.value);
      // Still shrinking: what is in the input now is the original photo, not the one to send.
      if (has && root.querySelector('[role="progressbar"]')) return;
      if (has === last) return;
      last = has;
      onFileRef.current?.(has);
    };
    const observer = new MutationObserver(look);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [name, watch]);

  return (
    <div className="min-w-0" ref={rootRef}>
      <ImageCaptureInput
        allowPdf
        camera
        directUpload={withoutAccount ? false : undefined}
        disabled={disabled}
        hint={hint}
        label={label}
        name={name}
        preset="slip"
        required={required}
        uploadPurpose={purpose}
      />
    </div>
  );
}
