"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import { hh69AnonymizeCohort } from "@/app/admin/enroll/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";

/**
 * PDPA clean-up with two steps: type the cohort title exactly (the button stays off until it
 * matches), then confirm in the dialog. The server checks the title again.
 */
export function Hh69AdminAnonymizeForm({
  cohortId,
  disabled,
  remaining,
  returnTo,
  title,
}: {
  cohortId: string;
  disabled?: boolean;
  remaining: number;
  returnTo: string;
  title: string;
}) {
  const [typed, setTyped] = useState("");
  const matches = typed.trim() === title.trim();

  return (
    <form action={hh69AnonymizeCohort} className="grid gap-4">
      <input name="cohortId" type="hidden" value={cohortId} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <label className="block">
        <span className={fieldLabel}>
          ขั้นที่ 1 พิมพ์ชื่อโครงการ <span className="font-semibold text-ink">{title}</span> ให้ตรงทุกตัวอักษร
        </span>
        <input
          autoComplete="off"
          className={fieldInput}
          disabled={disabled}
          name="confirmTitle"
          onChange={(event) => setTyped(event.target.value)}
          spellCheck={false}
          value={typed}
        />
        <span className={fieldHint}>{matches ? "ชื่อโครงการตรงแล้ว กดปุ่มด้านล่างเพื่อไปขั้นที่ 2" : "ปุ่มลบจะกดได้เมื่อชื่อโครงการตรง"}</span>
      </label>
      <div>
        <ConfirmSubmitButton
          className={buttonClass("danger", "md")}
          confirmLabel="ลบข้อมูลถาวร"
          details={
            <p>
              รายการที่จะลบ: <span className="font-semibold tabular-nums text-ink">{remaining}</span> รายการ ชื่อ นามสกุล ชื่อเล่น รหัสพนักงาน หมายเลขสมาชิก
              เบอร์โทร และ LINE ID จะถูกลบ เหลือเลขที่การจองและจำนวนที่นั่ง
            </p>
          }
          disabled={disabled || !matches}
          message={`ขั้นที่ 2 ยืนยันลบข้อมูลส่วนบุคคลของ "${title}" กู้คืนไม่ได้`}
          title="ลบข้อมูลส่วนบุคคลของโครงการนี้"
        >
          <Trash2 className="size-4" aria-hidden="true" />
          ลบข้อมูลส่วนบุคคลของโครงการนี้
        </ConfirmSubmitButton>
      </div>
    </form>
  );
}
