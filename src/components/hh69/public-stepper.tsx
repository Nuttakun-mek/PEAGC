import { Check } from "lucide-react";

import type { Hh69Step } from "@/lib/hh69/errors";

export const HH69_STEPS: { short: string; step: Hh69Step; title: string }[] = [
  { short: "ผู้สมัคร", step: 1, title: "ข้อมูลผู้สมัคร" },
  { short: "ข้อกำหนด", step: 2, title: "ข้อกำหนด" },
  { short: "เลือกกลุ่ม", step: 3, title: "เลือกกลุ่มเรียน" },
  { short: "ยืนยัน", step: 4, title: "ยืนยันการสมัคร" },
  { short: "เสร็จสิ้น", step: 5, title: "สมัครสำเร็จ" },
];

/** 1 ข้อมูลผู้สมัคร · 2 ข้อกำหนด · 3 เลือกกลุ่มเรียน · 4 ยืนยัน · 5 เสร็จสิ้น. Finished steps can be reopened (until step 5). */
export function Hh69Stepper({ current, onGo }: { current: Hh69Step; onGo: (step: Hh69Step) => void }) {
  return (
    <nav aria-label="ขั้นตอนการสมัคร">
      <ol className="grid grid-cols-5">
        {HH69_STEPS.map(({ short, step, title }, index) => {
          const done = step < current;
          const active = step === current;
          const circle = (
            <>
              <span
                className={`relative z-10 flex size-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                  active ? "bg-brand-600 text-white" : done ? "bg-brand-50 text-brand-600 ring-1 ring-brand-600/30" : "border border-line bg-white text-ink-subtle"
                }`}
              >
                {done ? <Check className="size-4" aria-hidden="true" /> : step}
              </span>
              <span className={`mt-1 text-xs leading-5 ${active ? "font-semibold text-brand-600" : done ? "font-medium text-ink-muted" : "text-ink-subtle"}`}>{short}</span>
            </>
          );
          return (
            <li className="relative flex justify-center" key={step}>
              {index < HH69_STEPS.length - 1 ? (
                <span aria-hidden="true" className={`absolute left-1/2 top-4 h-px w-full ${done ? "bg-brand-600/40" : "bg-line"}`} />
              ) : null}
              {done && current < 5 ? (
                <button
                  aria-label={`กลับไปขั้นที่ ${step} ${title}`}
                  className="relative flex min-h-11 min-w-11 flex-col items-center rounded-lg px-1"
                  onClick={() => onGo(step)}
                  type="button"
                >
                  {circle}
                </button>
              ) : (
                <div aria-current={active ? "step" : undefined} className="relative flex flex-col items-center px-1">
                  {circle}
                  {active ? <span className="sr-only">ขั้นปัจจุบัน {title}</span> : null}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
