"use client";

import { ArrowLeftRight, Check, Copy, X } from "lucide-react";
import { createContext, type ReactNode, useContext, useMemo, useRef, useState } from "react";

import { hh69MoveBooking } from "@/app/admin/enroll/actions";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";

export type Hh69RosterGroup = { free: number; id: string; label: string; learners: { id: string; name: string }[] };

const OpenMove = createContext<((bookingId: string) => void) | null>(null);

/**
 * One "ย้าย / สลับกลุ่ม" dialog for every learner of the project: the buttons in the lists only say
 * who, so a project with hundreds of learners does not carry hundreds of option lists.
 */
export function Hh69MoveProvider({ children, groups, returnTo }: { children: ReactNode; groups: Hh69RosterGroup[]; returnTo: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [bookingId, setBookingId] = useState("");
  const [target, setTarget] = useState("");
  const current = useMemo(() => groups.find((group) => group.learners.some((learner) => learner.id === bookingId)), [bookingId, groups]);
  const name = current?.learners.find((learner) => learner.id === bookingId)?.name ?? "";
  const others = groups.filter((group) => group.id !== current?.id);
  const open = others.filter((group) => group.free > 0);
  const swaps = others.filter((group) => group.learners.length > 0);

  function show(id: string) {
    setBookingId(id);
    setTarget("");
    dialogRef.current?.showModal();
  }

  return (
    <OpenMove.Provider value={show}>
      {children}
      <dialog
        aria-labelledby="hh69-move-title"
        className="confirm-dialog"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        ref={dialogRef}
      >
        <form action={hh69MoveBooking} onSubmit={() => dialogRef.current?.close()}>
          <input name="bookingId" type="hidden" value={bookingId} />
          <input name="returnTo" type="hidden" value={returnTo} />
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <p className="text-base font-semibold text-ink" id="hh69-move-title">
                ย้ายหรือสลับกลุ่มเรียน
              </p>
              <p className="mt-0.5 text-sm text-ink-muted">
                {name} · ตอนนี้อยู่กลุ่ม{current?.label}
              </p>
            </div>
            <button aria-label="ปิด" className="-m-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle hover:bg-neutral-bg hover:text-ink" onClick={() => dialogRef.current?.close()} type="button">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="px-5 py-4">
            <label className="block">
              <span className={fieldLabel}>ย้ายไป หรือสลับกับ</span>
              <select className={fieldInput} name="target" onChange={(event) => setTarget(event.target.value)} required value={target}>
                <option value="">เลือกกลุ่มหรือผู้เรียน</option>
                {open.length ? (
                  <optgroup label="ย้ายไปกลุ่มที่มีที่ว่าง">
                    {open.map((group) => (
                      <option key={group.id} value={`round:${group.id}`}>
                        {group.label} · ว่าง {group.free} ที่
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {swaps.map((group) => (
                  <optgroup key={group.id} label={`สลับกับผู้เรียนกลุ่ม${group.label}`}>
                    {group.learners.map((learner) => (
                      <option key={learner.id} value={`swap:${learner.id}`}>
                        {learner.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <span className={fieldHint}>เปลี่ยนเฉพาะคาบที่ยังไม่ถึง คาบที่เรียนไปแล้วและการเช็กชื่อยังอยู่ครบ</span>
            </label>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-line bg-canvas px-5 py-3 sm:flex-row sm:justify-end">
            <button className={buttonClass("secondary", "md")} onClick={() => dialogRef.current?.close()} type="button">
              ยกเลิก
            </button>
            <SubmitButton className={buttonClass("primary", "md")} disabled={!target} pendingText="กำลังย้าย...">
              <ArrowLeftRight aria-hidden="true" className="size-4" />
              {target.startsWith("swap:") ? "ยืนยันสลับกลุ่ม" : "ยืนยันย้ายกลุ่ม"}
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </OpenMove.Provider>
  );
}

export function Hh69MoveButton({ bookingId, disabled, name }: { bookingId: string; disabled: boolean; name: string }) {
  const show = useContext(OpenMove);
  return (
    <button aria-label={`ย้ายหรือสลับกลุ่มของ ${name}`} className={buttonClass("ghost", "sm")} disabled={disabled} onClick={() => show?.(bookingId)} type="button">
      <ArrowLeftRight aria-hidden="true" className="size-4" />
      ย้าย/สลับ
    </button>
  );
}

/** Copies a ready-made message (falls back to a prompt in browsers without clipboard access). */
export function Hh69CopyTextButton({ className, label, text }: { className?: string; label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("คัดลอกข้อความนี้", text);
    }
  }
  return (
    <button className={className ?? buttonClass("secondary", "sm")} onClick={copy} type="button">
      {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
      <span aria-live="polite">{copied ? "คัดลอกแล้ว" : label}</span>
    </button>
  );
}
