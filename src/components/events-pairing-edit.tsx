"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";

import { deleteGroup, updateGroup } from "@/app/admin/events/[eventId]/pairing/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { TimeField } from "@/components/ui/date-fields";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { useFormAnswer } from "@/components/use-form-answer";
import type { BoardGroup } from "@/lib/events/pairing-board";
import { appIcons } from "@/lib/icons";

const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

function GroupForm({ eventId, group, seated }: { eventId: string; group: BoardGroup; seated: number }) {
  const { banner, formRef, onSubmit, pending } = useFormAnswer(updateGroup);
  return (
    <form className="grid gap-4" onSubmit={onSubmit} ref={formRef}>
      {banner}
      <input name="eventId" type="hidden" value={eventId} />
      <input name="groupId" type="hidden" value={group.id} />
      <TimeField anyMinute defaultValue={group.teeTime} label="เวลาออกตัว" name="teeTime" />
      <div className="grid max-w-xs grid-cols-2 gap-3">
        <label>
          <span className={fieldLabel}>เริ่มที่หลุม</span>
          <select className={fieldInput} defaultValue={group.startHole} name="startHole">
            {numbers(1, 18).map((hole) => (
              <option key={hole}>{hole}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={fieldLabel}>รับกี่คน</span>
          <select className={fieldInput} defaultValue={group.capacity} name="capacity">
            {numbers(Math.max(seated, 1), 8).map((places) => (
              <option key={places}>{places}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span className={fieldLabel}>หมายเหตุ</span>
        <input className={fieldInput} defaultValue={group.note ?? ""} maxLength={200} name="note" placeholder="เช่น แคดดี้ / รถกอล์ฟ" />
      </label>
      <button aria-busy={pending || undefined} className={buttonClass("primary")} disabled={pending} type="submit">
        <appIcons.save aria-hidden="true" className="size-4" />
        {pending ? "กำลังบันทึก..." : `บันทึกก๊วน ${group.no}`}
      </button>
    </form>
  );
}

/** Time, hole, places and note of one group, and deleting it: one panel for the whole board. */
export function EventsPairingEdit({ eventId, group, onClose, seated }: { eventId: string; /** null = closed */ group: BoardGroup | null; onClose: () => void; /** players in the group now */ seated: number }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const groupId = group?.id;

  useEffect(() => {
    if (groupId) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [groupId]);

  return (
    <dialog
      aria-labelledby="edit-group-title"
      className="side-drawer"
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      onClose={onClose}
      ref={dialogRef}
    >
      {group ? (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <h2 className="text-h3 font-semibold text-ink" id="edit-group-title">
              แก้ไขก๊วน {group.no}
            </h2>
            <button aria-label="ปิด" className="-m-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-neutral-bg hover:text-ink" onClick={onClose} type="button">
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            <GroupForm eventId={eventId} group={group} key={group.id} seated={seated} />
            <form action={deleteGroup} className="mt-6 border-t border-line pt-5">
              <input name="eventId" type="hidden" value={eventId} />
              <input name="groupId" type="hidden" value={group.id} />
              <ConfirmSubmitButton
                className={`${buttonClass("danger")} w-full`}
                confirmLabel="ลบก๊วน"
                message={[
                  seated ? `ผู้เล่น ${seated} คนจะกลับไปอยู่ในช่อง “ยังไม่มีก๊วน”` : "ก๊วนนี้ยังไม่มีผู้เล่น",
                  group.hasScoreLink ? "ลิงก์กรอกสกอร์ของก๊วนนี้จะใช้ไม่ได้อีก" : "",
                ].join(" ")}
                title={`ลบก๊วน ${group.no}?`}
              >
                <appIcons.delete aria-hidden="true" className="size-4" />
                ลบก๊วนนี้
              </ConfirmSubmitButton>
            </form>
          </div>
        </>
      ) : null}
    </dialog>
  );
}
