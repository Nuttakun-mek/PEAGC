"use client";

import { useState, useTransition } from "react";

import { focusField } from "@/components/entry/focus-field";
import { EntrySlipFields } from "@/components/entry-slip-fields";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass } from "@/components/ui/styles";
import { sendEntrySlip } from "@/lib/entries/pay-actions";
import { type EntrySlipField, entrySlipErrors, entrySlipFieldId, firstEntrySlipError } from "@/lib/entries/pay-fields";

/**
 * Sends the slip of one entry from the entrant's own page. Not a `<form action>`: React empties the
 * fields after an action, and a chosen file cannot be put back, so a refused slip would cost all typing.
 */
export function PaymentEntryForm({ payerName, today, token }: { payerName: string; today: string; token: string }) {
  const [values, setValues] = useState({ payerName, transferredDate: today, transferredTime: "" });
  const [hasFile, setHasFile] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<EntrySlipField, string>>>({});
  const [failure, setFailure] = useState("");
  const [pending, startTransition] = useTransition();

  const clear = (field: EntrySlipField) => setErrors((current) => ({ ...current, [field]: undefined }));

  function submit(event: React.FormEvent<HTMLFormElement>) {
    // Already stopped by the picker: the photo is still being shrunk, or the phone is offline. It says so itself.
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (pending) return;
    setFailure("");
    const found = entrySlipErrors({ ...values, hasFile }, new Date());
    setErrors(found);
    const first = firstEntrySlipError(found);
    if (first) {
      focusField(entrySlipFieldId(first.field));
      return;
    }

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const result = await sendEntrySlip(token, formData);
        if (result.ok) {
          // The page comes back without this form; show the state that took its place.
          document.getElementById("payment")?.scrollIntoView({ block: "start" });
        } else if (result.field) {
          setErrors({ [result.field]: result.message });
          focusField(entrySlipFieldId(result.field));
        } else {
          setFailure(result.message);
        }
      } catch {
        setFailure("ส่งสลิปไม่สำเร็จ ข้อมูลที่กรอกยังอยู่ ตรวจอินเทอร์เน็ตแล้วกดส่งอีกครั้ง");
      }
    });
  }

  return (
    // "post": pressed before the page is ready, the browser sends the form itself, and the name must not end up in the address.
    <form className="space-y-4" method="post" noValidate onSubmit={submit}>
      <EntrySlipFields
        errors={errors}
        onChange={(field, value) => {
          setValues((current) => ({ ...current, [field]: value }));
          clear(field);
        }}
        onFile={(has) => {
          setHasFile(has);
          if (has) clear("slip");
        }}
        today={today}
        values={values}
      />
      {failure ? <StatusBanner tone="error">{failure}</StatusBanner> : null}
      <button aria-busy={pending || undefined} className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} disabled={pending} type="submit">
        {pending ? "กำลังส่งสลิป..." : "ส่งสลิป"}
      </button>
    </form>
  );
}
