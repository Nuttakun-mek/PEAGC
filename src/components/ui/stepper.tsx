import { Check } from "lucide-react";

export type StepperStep = { key: string; /** Under the circle: one or two short words. */ short: string; title: string };

// Complete class names, so Tailwind finds them.
const columns: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4", 5: "grid-cols-5", 6: "grid-cols-6" };

/**
 * Numbered steps of a sign-up form. Finished steps can be opened again, except when `locked`
 * (the last step, when everything has been sent).
 */
export function Stepper({
  current,
  label = "ขั้นตอนการสมัคร",
  locked = false,
  onGo,
  steps,
}: {
  /** Index in `steps`. */
  current: number;
  label?: string;
  locked?: boolean;
  onGo: (index: number) => void;
  steps: readonly StepperStep[];
}) {
  return (
    <nav aria-label={label}>
      <ol className={`grid ${columns[steps.length] ?? "grid-flow-col auto-cols-fr"}`}>
        {steps.map(({ key, short, title }, index) => {
          const done = index < current;
          const active = index === current;
          const circle = (
            <>
              <span
                className={`relative z-10 flex size-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                  active ? "bg-brand-600 text-white" : done ? "bg-brand-50 text-brand-600 ring-1 ring-brand-600/30" : "border border-line bg-white text-ink-subtle"
                }`}
              >
                {done ? <Check className="size-4" aria-hidden="true" /> : index + 1}
              </span>
              <span className={`mt-1 text-xs leading-5 ${active ? "font-semibold text-brand-600" : done ? "font-medium text-ink-muted" : "text-ink-subtle"}`}>{short}</span>
            </>
          );
          return (
            <li className="relative flex justify-center" key={key}>
              {index < steps.length - 1 ? (
                <span aria-hidden="true" className={`absolute left-1/2 top-4 h-px w-full ${done ? "bg-brand-600/40" : "bg-line"}`} />
              ) : null}
              {done && !locked ? (
                <button
                  aria-label={`กลับไปขั้นที่ ${index + 1} ${title}`}
                  className="relative flex min-h-11 min-w-11 flex-col items-center rounded-lg px-1"
                  onClick={() => onGo(index)}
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
