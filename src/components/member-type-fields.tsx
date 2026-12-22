"use client";

import { useEffect, useRef, useState } from "react";

import { LessonsCoachCodeFields } from "@/components/lessons-coach-code-fields";
import { fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { type CoachCodeBook, type SavedCode, coachCode, nextCodeNo } from "@/lib/lessons/coach-code";
import { type MemberType, NO_REPLACEMENT, generalType, instructorType } from "@/lib/membership/member-type";

/** The two types on the approval card, each with the number the member will get. */
export function MemberReviewType({
  asInstructor,
  disabled,
  generalCode,
  hasLogin,
  instructorCode,
  types,
}: {
  asInstructor: boolean;
  disabled: boolean;
  generalCode: string | null;
  hasLogin: boolean;
  instructorCode: string | null;
  types: MemberType[];
}) {
  const general = generalType(types);
  const teacher = instructorType(types);
  const chosen = asInstructor && hasLogin ? teacher?.id : general?.id;
  if (!general || !teacher) return null;

  return (
    <fieldset className="rounded-lg border border-line bg-white p-3">
      <legend className="px-1 text-xs font-semibold text-ink-subtle">ประเภทสมาชิก</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          { code: generalCode, note: null, off: false, type: general },
          { code: instructorCode, note: hasLogin ? "เปิดหน้าผู้สอนให้ทันที" : "ต้องมีบัญชีเข้าสู่ระบบก่อน", off: !hasLogin, type: teacher },
        ].map(({ code, note, off, type }) => (
          <label
            className={`flex min-h-12 items-center gap-2.5 rounded-lg border px-3 py-2 ${off ? "opacity-60" : "cursor-pointer"} border-line hover:border-brand-600 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50`}
            key={type.id}
          >
            <input
              className="size-4 shrink-0 accent-brand-600"
              defaultChecked={chosen === type.id}
              disabled={disabled || off}
              name="memberTypeId"
              type="radio"
              value={type.id}
            />
            <span className="min-w-0 text-sm">
              <span className="block font-semibold text-ink">{type.name}</span>
              <span className="block text-xs text-ink-subtle">
                {[code ? `เลข ${code}` : null, note].filter(Boolean).join(" · ") || "ระบบออกเลขให้"}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Member type in the add and edit forms. An instructor also gets the number fields here, and
 * turning one back into a general member asks who takes over the classes still ahead.
 */
export function MemberTypeFields({
  blocked,
  codeBook,
  currentId,
  disabled,
  instructor,
  load,
  memberCode,
  others,
  types,
}: {
  /** why "ผู้สอน" cannot be chosen now; null = it can */
  blocked: string | null;
  codeBook?: CoachCodeBook | null;
  currentId: string;
  disabled: boolean;
  instructor?: { coachId: string; saved: SavedCode };
  /** what the instructor still has ahead, in words; null = nothing */
  load: string | null;
  memberCode: string | null;
  others: { id: string; name: string }[];
  types: MemberType[];
}) {
  const [value, setValue] = useState(currentId);
  const selectRef = useRef<HTMLSelectElement>(null);
  const onlyType = codeBook?.types.length === 1 ? codeBook.types[0] : null;
  const nextNo = codeBook && onlyType ? nextCodeNo(codeBook.rows, onlyType.id) : null;
  const nextCode = codeBook && onlyType && nextNo ? coachCode(codeBook.prefix, onlyType.code, nextNo) : null;
  const teaches = Boolean(types.find((type) => type.id === currentId)?.is_instructor);
  const chosen = Boolean(types.find((type) => type.id === value)?.is_instructor);

  // React resets the form after every save: what is shown goes back with the select.
  useEffect(() => {
    const form = selectRef.current?.form;
    if (!form) return;
    const onReset = () => setValue(currentId);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [currentId]);

  return (
    <fieldset className="grid gap-4 rounded-lg border border-line bg-canvas p-4">
      <legend className="px-1 text-sm font-semibold text-ink">
        ประเภทสมาชิก{memberCode ? <span className="font-normal tabular-nums text-ink-muted"> · เลข {memberCode}</span> : null}
      </legend>
      <label className="block sm:max-w-xs">
        <span className="sr-only">ประเภทสมาชิก</span>
        <select className={fieldInput} defaultValue={currentId} disabled={disabled} name="memberTypeId" onChange={(event) => setValue(event.target.value)} ref={selectRef} required={types.length > 0}>
          {types.length ? null : <option value="">ยังไม่มีประเภทสมาชิก</option>}
          {types.map((type) => (
            <option disabled={type.is_instructor && !teaches && Boolean(blocked)} key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
        {!teaches && !chosen && blocked ? <span className={fieldHint}>{blocked}</span> : null}
      </label>

      {chosen && !teaches ? (
        <p aria-live="polite" className="text-sm text-ink">
          บันทึกแล้วระบบจะเปิดหน้าผู้สอนให้บัญชีนี้ และเปลี่ยนเลขสมาชิกเป็นเลขผู้สอน{nextCode ? ` ${nextCode} (คนที่เคยเป็นผู้สอนได้เลขเดิม)` : ""}
        </p>
      ) : null}

      {chosen && teaches && instructor && codeBook ? (
        <LessonsCoachCodeFields book={codeBook} coachId={instructor.coachId} disabled={disabled} key={`${instructor.saved.typeId}:${instructor.saved.no}`} required saved={instructor.saved} />
      ) : null}

      {!chosen && teaches ? (
        <div aria-live="polite" className="grid gap-3">
          <p className="text-sm text-ink">บันทึกแล้วบัญชีนี้จะเปิดหน้าผู้สอนไม่ได้ และได้เลขสมาชิกปกติที่ว่างถัดไป</p>
          {load ? (
            <label className="block sm:max-w-md">
              <span className={fieldLabel}>
                ผู้สอนแทน
                <span aria-hidden="true" className="text-danger">
                  {" "}*
                </span>
              </span>
              <select className={fieldInput} data-required-message="กรุณาเลือกผู้สอนแทน" defaultValue="" disabled={disabled} name="replacementCoachId" required>
                <option disabled value="">
                  เลือกผู้สอนแทน
                </option>
                {others.map((coach) => (
                  <option key={coach.id} value={coach.id}>
                    {coach.name}
                  </option>
                ))}
                <option value={NO_REPLACEMENT}>ยังไม่ระบุผู้สอน</option>
              </select>
              <span className={fieldHint}>ยังมี {load} ที่ต้องสอน ระบบจะย้ายให้ผู้สอนที่เลือก คาบที่ผ่านไปแล้วไม่เปลี่ยน</span>
            </label>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}
