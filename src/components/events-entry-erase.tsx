"use client";

import { useState } from "react";

import { eraseEntries } from "@/app/admin/events/[eventId]/entries/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";

/** Erasing personal data cannot be undone: the event's name is typed first, then the dialog asks once more. The server checks the name again. */
export function EventsEntryErase({ count, eventId, eventName }: { count: number; eventId: string; eventName: string }) {
  const [typed, setTyped] = useState("");
  const DeleteIcon = appIcons.delete;
  return (
    <form action={eraseEntries} className="grid max-w-xl gap-3">
      <input name="eventId" type="hidden" value={eventId} />
      <label className="block">
        <span className={fieldLabel}>
          พิมพ์ชื่อกิจกรรม <span className="font-semibold text-ink">{eventName}</span> เพื่อยืนยัน
        </span>
        <input autoComplete="off" className={fieldInput} name="confirmName" onChange={(event) => setTyped(event.target.value)} spellCheck={false} value={typed} />
      </label>
      <div>
        <ConfirmSubmitButton
          className={buttonClass("danger")}
          confirmLabel="ลบข้อมูลถาวร"
          disabled={typed.trim() !== eventName.trim()}
          message={`ลบชื่อ รหัส เบอร์โทร และเลขสมาชิกสมาคมของผู้สมัคร ${count} คน กู้คืนไม่ได้`}
          title="ลบข้อมูลส่วนตัว?"
        >
          <DeleteIcon aria-hidden="true" className="size-4" />
          ลบข้อมูลส่วนตัว {count} คน
        </ConfirmSubmitButton>
      </div>
    </form>
  );
}
