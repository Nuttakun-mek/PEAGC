"use client";

import { X } from "lucide-react";
import { useRef } from "react";

/**
 * Opens the privacy notice over the membership form instead of navigating to /privacy, so what
 * the applicant has typed stays in the form.
 */
export function PrivacyNoticeDialog({
  children,
  policyDate,
  triggerLabel,
}: {
  children: React.ReactNode;
  policyDate: string;
  triggerLabel: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => dialogRef.current?.close();

  return (
    <>
      <button
        className="font-semibold text-brand-600 underline underline-offset-4 hover:text-brand-700"
        onClick={() => dialogRef.current?.showModal()}
        type="button"
      >
        {triggerLabel}
      </button>
      <dialog
        aria-labelledby="privacy-notice-title"
        className="confirm-dialog"
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
        ref={dialogRef}
        style={{ width: "min(42rem, calc(100vw - 2rem))" }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-base font-semibold text-ink" id="privacy-notice-title">
              ประกาศความเป็นส่วนตัว
            </p>
            <p className="mt-0.5 text-xs text-ink-subtle">ฉบับวันที่ {policyDate}</p>
          </div>
          <button
            aria-label="ปิด"
            className="-m-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-neutral-bg hover:text-ink"
            onClick={close}
            type="button"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="max-h-[65vh] overflow-y-auto px-5 py-4 text-left">{children}</div>
        <div className="flex justify-end border-t border-line px-5 py-3">
          <button
            className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
            onClick={close}
            type="button"
          >
            รับทราบ
          </button>
        </div>
      </dialog>
    </>
  );
}
