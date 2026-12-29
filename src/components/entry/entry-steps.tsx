import { Check } from "lucide-react";

import type { EntryStep } from "@/lib/entries/state";

const circle: Record<EntryStep["state"], string> = {
  current: "border-2 border-gold-500 bg-white text-gold-ink ring-4 ring-gold-500/15",
  done: "bg-brand-600 text-white",
  problem: "border-2 border-warning bg-warning-bg text-warning ring-4 ring-warning/15",
  waiting: "border-2 border-line bg-white text-ink-subtle",
};

/** Where one entry stands, from สมัคร to ประกาศผล; the same look as the steps of a membership application. */
export function EntrySteps({ steps }: { steps: EntryStep[] }) {
  return (
    <ol aria-label="ขั้นตอนของใบสมัคร" className="flex">
      {steps.map(({ key, label, state }, index) => (
        <li className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center" key={key}>
          <div className="flex w-full items-center">
            <span className={`h-0.5 flex-1 ${index === 0 ? "opacity-0" : state === "waiting" ? "bg-line" : "bg-brand-600"}`} />
            <span
              aria-current={state === "current" || state === "problem" ? "step" : undefined}
              className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${circle[state]}`}
            >
              {state === "done" ? <Check aria-hidden="true" className="size-3.5" /> : state === "problem" ? "!" : index + 1}
            </span>
            <span className={`h-0.5 flex-1 ${index === steps.length - 1 ? "opacity-0" : state === "done" ? "bg-brand-600" : "bg-line"}`} />
          </div>
          <span className={`text-xs ${state === "waiting" ? "font-medium text-ink-subtle" : "font-semibold text-ink"}`}>
            {label}
            {state === "done" ? <span className="sr-only"> (เสร็จแล้ว)</span> : null}
            {state === "problem" ? <span className="sr-only"> (ต้องแก้ไข)</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
