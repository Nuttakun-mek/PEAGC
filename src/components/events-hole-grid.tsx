"use client";

import { useState } from "react";

import { EventCourseScorecard } from "@/components/event-course-scorecard";
import { buttonClass } from "@/components/ui/styles";
import { type HoleField, holeProblems, readHoleNumbers } from "@/lib/scoring/courses";
import { HOLES } from "@/lib/scoring/engine";

type HoleValues = (number | null)[];

const rowTexts: Record<HoleField, { cell: string; hint?: string; title: string }> = {
  par: { cell: "พาร์หลุม", title: "พาร์" },
  si: { cell: "ลำดับความยาก (SI) หลุม", hint: "เลข 1 = หลุมที่ยากที่สุด ใช้เลข 1-18 เลขละหนึ่งหลุม ตามสกอร์การ์ดของสนาม", title: "ลำดับความยาก (SI)" },
  yards: { cell: "ระยะหลุม", hint: "ไม่บังคับ ถ้าใส่ต้องครบ 18 หลุม", title: "ระยะ (หลา)" },
};

/** No further digit can follow: par has one, SI starts with 1 or is done, yards have three. */
const isFinished: Record<HoleField, (value: number) => boolean> = {
  par: () => true,
  si: (value) => value !== 1,
  yards: (value) => value >= 100,
};

const cellClass = "h-11 w-full min-w-0 rounded-lg border px-0 text-center tabular-nums outline-none focus:ring-4";
const cellTone = {
  right: "border-line bg-white text-ink focus:border-brand-600 focus:ring-brand-600/10",
  wrong: "border-danger bg-danger-bg font-semibold text-danger focus:border-danger focus:ring-danger/10",
};

/**
 * Par and stroke index (and yards) of 18 holes, typed the way the card is read: the cursor moves on
 * by itself, and a pasted row of numbers goes into the holes that follow. Repeated and impossible
 * numbers are marked at once.
 * Field names: `par1`..`par18`, `si1`..`si18` and `yards1`..`yards18` (read by the course and scoring-rules actions).
 */
export function HoleGrid({
  copyFrom = [],
  disabled,
  idPrefix,
  pars,
  preview = false,
  strokeIndex,
  yards,
}: {
  /** Other tees of the course whose par and SI can be taken over. */
  copyFrom?: { name: string; pars: number[]; strokeIndex: number[] }[];
  disabled?: boolean;
  idPrefix: string;
  pars: HoleValues;
  /** Show the finished scorecard underneath. */
  preview?: boolean;
  strokeIndex: HoleValues;
  /** Leave out to not ask for yards. */
  yards?: HoleValues;
}) {
  const [rows, setRows] = useState<Record<HoleField, HoleValues>>({ par: pars, si: strokeIndex, yards: yards ?? [] });
  const fields: HoleField[] = yards ? ["par", "si", "yards"] : ["par", "si"];

  function goTo(field: HoleField, index: number) {
    if (index < HOLES) return document.getElementById(`${idPrefix}-${field}${index + 1}`)?.focus();
    const nextRow = fields[fields.indexOf(field) + 1];
    if (nextRow) goTo(nextRow, 0);
  }

  /** One number for this hole, or several for the holes from here on. */
  function enter(field: HoleField, index: number, text: string) {
    const numbers = readHoleNumbers(field, text).slice(0, HOLES - index);
    if (!numbers.length && /[^\s,]/.test(text)) return; // letters: keep what was there
    const values = [...rows[field]];
    values.splice(index, numbers.length || 1, ...(numbers.length ? numbers : [null]));
    setRows({ ...rows, [field]: values });
    if (numbers.length > 1 || (numbers.length && (isFinished[field](numbers[0]) || /[\s,]$/.test(text)))) goTo(field, index + numbers.length);
  }

  return (
    <div className="grid gap-5">
      {disabled ? null : <p className="text-sm text-ink-muted">พิมพ์ตัวเลขต่อกันได้เลย ช่องจะเลื่อนไปหลุมถัดไปเอง หรือคัดลอกเลขทั้ง 18 หลุมมาวางในช่องหลุม 1</p>}
      {copyFrom.length && !disabled ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-muted">พาร์และ SI เหมือนทีอื่น:</span>
          {copyFrom.map((tee) => (
            <button className={buttonClass("secondary", "sm")} key={tee.name} onClick={() => setRows({ ...rows, par: tee.pars, si: tee.strokeIndex })} type="button">
              คัดลอกจาก{tee.name}
            </button>
          ))}
        </div>
      ) : null}
      {fields.map((field) => {
        const values = rows[field];
        const { cell, hint, title } = rowTexts[field];
        const problem = holeProblems(field, values);
        const problemId = `${idPrefix}-${field}-problem`;
        const filled = values.filter((value) => value !== null).length;
        const total = (from: number, to: number) => values.slice(from, to).reduce<number>((sum, value) => sum + (value ?? 0), 0);
        return (
          <div aria-labelledby={`${idPrefix}-${field}-title`} key={field} role="group">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-sm font-semibold text-ink" id={`${idPrefix}-${field}-title`}>{title}</p>
              <p className="text-sm tabular-nums text-ink-muted">
                {filled < HOLES ? (filled ? `ใส่แล้ว ${filled} จาก 18 หลุม` : "") : field === "si" ? (problem ? "" : "ครบ 1-18 แล้ว") : `รวม ${total(0, HOLES).toLocaleString("th-TH")}`}
              </p>
            </div>
            {hint ? <p className="mt-0.5 text-sm text-ink-subtle">{hint}</p> : null}
            {[0, 9].map((from) => (
              <div className="mt-2 grid grid-cols-5 gap-1.5 sm:grid-cols-10" key={from}>
                {values.slice(from, from + 9).map((value, offset) => {
                  const index = from + offset;
                  const wrong = problem?.holes.includes(index + 1);
                  return (
                    <div key={index}>
                      <label className="block text-center text-xs tabular-nums text-ink-subtle" htmlFor={`${idPrefix}-${field}${index + 1}`}>{index + 1}</label>
                      <input
                        aria-describedby={wrong ? problemId : undefined}
                        aria-invalid={wrong || undefined}
                        aria-label={`${cell} ${index + 1}`}
                        autoComplete="off"
                        className={`${cellClass} ${cellTone[wrong ? "wrong" : "right"]}`}
                        disabled={disabled}
                        id={`${idPrefix}-${field}${index + 1}`}
                        inputMode="numeric"
                        name={`${field}${index + 1}`}
                        onChange={(event) => enter(field, index, event.target.value)}
                        onFocus={(event) => event.target.select()}
                        onKeyDown={(event) => {
                          const back = event.key === "Backspace" && !event.currentTarget.value && index > 0;
                          if (event.key !== "Enter" && !back) return;
                          event.preventDefault();
                          goTo(field, back ? index - 1 : index + 1);
                        }}
                        onPaste={(event) => {
                          // The box itself would drop the line breaks between the numbers.
                          event.preventDefault();
                          enter(field, index, event.clipboardData.getData("text"));
                        }}
                        required={field !== "yards"}
                        type="text"
                        value={value ?? ""}
                      />
                    </div>
                  );
                })}
                {field === "si" ? null : (
                  <div className="text-center">
                    <span className="block text-xs text-ink-subtle">{from ? "เก้าหลัง" : "เก้าแรก"}</span>
                    <span className="flex h-11 items-center justify-center font-semibold tabular-nums text-ink">{total(from, from + 9).toLocaleString("th-TH")}</span>
                  </div>
                )}
              </div>
            ))}
            <p aria-live="polite" className="mt-1.5 text-sm font-medium text-danger empty:hidden" id={problemId}>{problem?.text}</p>
          </div>
        );
      })}
      {preview && rows.par.some((value) => value !== null) ? (
        <div className="max-w-lg rounded-lg border border-line p-3 sm:p-4">
          <p className="mb-2 text-sm font-semibold text-ink">ตัวอย่างสกอร์การ์ด เทียบกับการ์ดของสนามก่อนบันทึก</p>
          <EventCourseScorecard pars={rows.par} strokeIndex={rows.si} yards={rows.yards} />
        </div>
      ) : null}
    </div>
  );
}
