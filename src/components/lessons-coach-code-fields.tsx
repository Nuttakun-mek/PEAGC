"use client";

import { useEffect, useId, useRef, useState } from "react";

import { fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { COACH_CODE_NO_MAX, type CoachCodeBook, type SavedCode, coachCodeHint } from "@/lib/lessons/coach-code";

/**
 * Type and number of an instructor's code, inside the instructor form. Render it with a `key` of
 * the saved code, so the fields follow a save.
 */
export function LessonsCoachCodeFields({ book, coachId, disabled, required = false, saved }: { book: CoachCodeBook; coachId?: string; disabled: boolean; /** an instructor with a login always has a number */ required?: boolean; saved: SavedCode }) {
  const hintId = useId();
  const numberRef = useRef<HTMLInputElement>(null);
  const savedType = saved.typeId ?? "";
  const savedNo = saved.no === null ? "" : String(saved.no);
  const [typeId, setTypeId] = useState(savedType);
  const [no, setNo] = useState(savedNo);
  const hint = coachCodeHint({ book, coachId, no, saved, typeId });

  // React resets the form after every save: the hint goes back with the fields.
  useEffect(() => {
    const form = numberRef.current?.form;
    if (!form) return;
    const onReset = () => {
      setTypeId(savedType);
      setNo(savedNo);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [savedNo, savedType]);

  function pickType(next: string) {
    // A number belongs to its type: another type starts empty, so the system gives the next one.
    const number = next === savedType ? savedNo : "";
    setTypeId(next);
    setNo(number);
    if (numberRef.current) numberRef.current.value = number;
  }

  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-4 @md:max-w-md">
        <label className="block min-w-0">
          <span className={fieldLabel}>ประเภทผู้สอน</span>
          <select className={fieldInput} defaultValue={savedType} disabled={disabled} name="coachTypeId" onChange={(event) => pickType(event.target.value)}>
            {required && savedType ? null : <option value="">ยังไม่กำหนด</option>}
            {book.types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.code} · {type.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>เลขที่</span>
          <input
            aria-describedby={hintId}
            className={`${fieldInput} tabular-nums`}
            defaultValue={savedNo}
            disabled={disabled || !typeId}
            inputMode="numeric"
            max={COACH_CODE_NO_MAX}
            min={1}
            name="coachCodeNo"
            onChange={(event) => setNo(event.target.value)}
            placeholder="อัตโนมัติ"
            ref={numberRef}
            step={1}
            type="number"
          />
        </label>
      </div>
      <span aria-live="polite" className={hint.problem ? "mt-1 block text-xs font-medium text-danger" : fieldHint} id={hintId}>
        {hint.text}
      </span>
    </div>
  );
}
