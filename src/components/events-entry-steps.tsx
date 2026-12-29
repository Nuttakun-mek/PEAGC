import { ArrowRight, Check, Circle, CircleAlert, CircleDot } from "lucide-react";
import Link from "next/link";

import { setEventStatus } from "@/app/admin/events/actions";
import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass } from "@/components/ui/styles";
import type { WorkflowNext, WorkflowStep } from "@/lib/events/workflow";

const states: Record<WorkflowStep["state"], { icon: typeof Check; said: string; tone: string }> = {
  attention: { icon: CircleAlert, said: "ต้องทำ", tone: "text-warning" },
  done: { icon: Check, said: "เสร็จแล้ว", tone: "text-success" },
  later: { icon: Circle, said: "ยังไม่ถึง", tone: "text-ink-subtle" },
  now: { icon: CircleDot, said: "กำลังทำ", tone: "text-brand-600" },
};

function NextAction({ action, eventId, eventName }: { action: NonNullable<WorkflowNext["action"]>; eventId: string; eventName: string }) {
  if ("href" in action) {
    return (
      <Link className={buttonClass("primary", "lg")} href={action.href}>
        {action.label}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    );
  }
  if ("copy" in action) return <EventsCopyLinkButton label={action.label} path={action.copy} size="lg" title={eventName} variant="primary" />;
  return (
    <form action={setEventStatus} className="grid sm:block">
      <input name="eventId" type="hidden" value={eventId} />
      <input name="status" type="hidden" value={action.status} />
      <SubmitButton className={buttonClass("primary", "lg")}>{action.label}</SubmitButton>
    </form>
  );
}

/** "ขั้นตอนการจัดงาน": the one thing to do next, then every step of the event as a short link with its numbers. */
export function EventsEntrySteps({ eventId, eventName, next, steps }: { eventId: string; eventName: string; next: WorkflowNext; steps: WorkflowStep[] }) {
  return (
    <section aria-label="ขั้นตอนการจัดงาน" className="mt-5 overflow-hidden rounded-xl border border-line bg-white shadow-card">
      <div className="flex flex-col gap-4 border-l-4 border-brand-600 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5" data-next-step={next.step ?? ""}>
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-subtle">{next.action ? "ทำต่อ" : "ตอนนี้"}</p>
          <h2 className="mt-0.5 text-h2 font-semibold text-ink">{next.title}</h2>
          <p className="mt-1 text-sm text-ink-muted">{next.detail}</p>
        </div>
        {next.action ? <div className="grid shrink-0 sm:block"><NextAction action={next.action} eventId={eventId} eventName={eventName} /></div> : null}
      </div>
      <ol className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-4">
        {steps.map((step) => {
          const { icon: Icon, said, tone } = states[step.state];
          return (
            <li className="bg-white" data-state={step.state} data-step={step.key} key={step.key}>
              <Link className="flex h-full min-h-16 items-start gap-2 px-3 py-2.5 transition hover:bg-canvas sm:px-4" href={step.href}>
                <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${tone}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{step.label}</span>
                  <span className={`block text-sm tabular-nums ${step.state === "attention" ? "font-semibold text-warning" : "text-ink-muted"}`}>{step.detail}</span>
                  <span className="sr-only"> ({said})</span>
                </span>
              </Link>
            </li>
          );
        })}
        {/* Fills the last row, so no grey cell shows. */}
        {steps.length % 2 ? <li aria-hidden="true" className="bg-white sm:hidden" /> : null}
        {steps.length % 4 ? <li aria-hidden="true" className={`hidden bg-white sm:block ${["", "sm:col-span-3", "sm:col-span-2", ""][steps.length % 4]}`} /> : null}
      </ol>
    </section>
  );
}
