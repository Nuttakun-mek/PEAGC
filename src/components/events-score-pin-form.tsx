"use client";

import { useId, useRef, useState } from "react";

import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiTime } from "@/lib/display";
import type { Who } from "@/lib/scoring/group-sync";

export type PinPerson = { hasPhone: boolean; name: string; registrationId: string };

const refusals: Record<string, string> = {
  closed: "ปิดรับสกอร์ของก๊วนนี้แล้ว ติดต่อเจ้าหน้าที่สกอร์",
  incomplete: "มีการ์ดที่ยังไม่ครบ 18 หลุม กรอกให้ครบก่อน",
  locked: "การ์ดใบนี้ยืนยันแล้ว แก้จากหน้านี้ไม่ได้",
  "no-phone": "ไม่มีเบอร์โทรของคนนี้ในระบบ ให้เจ้าหน้าที่สกอร์ช่วย",
  "not-allowed": "เจ้าหน้าที่ให้คนอื่นเป็นคนลงสกอร์ของก๊วนนี้แล้ว",
  "not-found": "ไม่พบชื่อนี้ในก๊วนแล้ว โหลดหน้าใหม่",
  nothing: "คนนี้ไม่มีการ์ดที่ต้องเซ็นแล้ว",
  offline: "ส่งไม่สำเร็จ ตรวจสัญญาณแล้วลองอีกครั้ง",
  outdated: "ระบบเพิ่งอัปเดต โหลดหน้านี้ใหม่แล้วลองอีกครั้ง",
  replaced: "QR ใบนี้ถูกเปลี่ยนแล้ว สแกน QR ใบใหม่ของก๊วน",
  who: "บอกก่อนว่าใครเป็นคนลงสกอร์",
  "wrong-pin": "เลขไม่ตรงกับเบอร์โทรที่ให้ไว้ ตรวจชื่อและเลข 4 ตัวท้ายอีกครั้ง",
};

/** What to tell people when a step on the group's page was not taken. */
export function linkRefusal(status: string, lockedUntil: string | null = null) {
  if (status === "pin-locked") {
    return `ใส่เลขผิดหลายครั้ง ระบบพักไว้ 15 นาที${lockedUntil ? ` ลองใหม่ได้หลัง ${formatThaiTime(lockedUntil)}` : ""} หรือให้เจ้าหน้าที่สกอร์ช่วย`;
  }
  return refusals[status] ?? refusals.offline;
}

/**
 * A player says who they are on the group's page, where nobody is signed in: their name and the
 * last four digits of their phone. `onSubmit` answers null when it worked, else what went wrong.
 */
export function ScorePinForm({
  message = null,
  onSubmit,
  people,
  submitLabel,
}: {
  /** What went wrong before the form was shown. */
  message?: string | null;
  onSubmit: (who: Who) => Promise<string | null>;
  people: PinPerson[];
  submitLabel: string;
}) {
  const id = useId();
  const pinRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState(message);
  const [busy, setBusy] = useState(false);
  const person = people.length === 1 ? people[0] : people.find((item) => item.registrationId === picked);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!person) {
      setError("เลือกชื่อของคุณก่อน");
      document.getElementById(`${id}-0`)?.focus();
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError("ใส่เลขท้ายเบอร์โทรให้ครบ 4 ตัว");
      pinRef.current?.focus();
      return;
    }
    setBusy(true);
    const wrong = await onSubmit({ pin, registrationId: person.registrationId }).catch(() => refusals.offline);
    setBusy(false);
    setError(wrong);
    if (wrong) pinRef.current?.select();
    else setPin("");
  }

  return (
    <form className="grid gap-3" noValidate onSubmit={submit}>
      {people.length > 1 ? (
        <fieldset>
          <legend className={fieldLabel}>ชื่อของคุณ</legend>
          <div className="mt-1.5 grid gap-2">
            {people.map((item, index) => (
              <label
                className={`flex min-h-12 items-center gap-3 rounded-lg border border-line bg-white px-3 py-2 text-base has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 ${item.hasPhone ? "text-ink" : "text-ink-subtle"}`}
                key={item.registrationId}
              >
                <input
                  checked={picked === item.registrationId}
                  className="size-5 shrink-0 accent-brand-600"
                  disabled={!item.hasPhone}
                  id={`${id}-${index}`}
                  name={`${id}-person`}
                  onChange={() => {
                    setPicked(item.registrationId);
                    setError(null);
                  }}
                  type="radio"
                />
                <span className="min-w-0">
                  {item.name}
                  {item.hasPhone ? null : <span className="block text-sm">ไม่มีเบอร์โทรในระบบ ให้เจ้าหน้าที่สกอร์ช่วย</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div>
        <label className={fieldLabel} htmlFor={`${id}-pin`}>
          เลขท้ายเบอร์โทร 4 ตัว{person ? ` ของ ${person.name}` : ""}
        </label>
        <input
          aria-describedby={`${id}-hint ${id}-error`}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          className={`${fieldInputClass("lg")} max-w-40 text-center tracking-[0.4em] tabular-nums`}
          id={`${id}-pin`}
          inputMode="numeric"
          maxLength={4}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
          // The next person's digits must not land in the form that is still being checked.
          readOnly={busy}
          ref={pinRef}
          value={pin}
        />
        <span className={fieldHint} id={`${id}-hint`}>เบอร์ที่ให้ไว้กับชมรมหรือตอนสมัคร</span>
      </div>
      <p aria-live="polite" className="text-sm font-medium text-danger empty:hidden" id={`${id}-error`}>
        {error}
      </p>
      <button aria-busy={busy || undefined} className={`${buttonClass("primary", "lg")} w-full sm:w-auto sm:justify-self-start`} disabled={busy} type="submit">
        {busy ? "กำลังตรวจ..." : submitLabel}
      </button>
    </form>
  );
}
