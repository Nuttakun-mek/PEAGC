"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useRef, useState } from "react";

import { hh69SaveCohort } from "@/app/admin/enroll/actions";
import {
  Hh69CohortCourseFields,
  Hh69CohortNameFields,
  Hh69CohortPageFields,
  Hh69CohortPublishField,
  Hh69CohortSkipDates,
  Hh69CohortTermsFields,
  Hh69CohortWindowFields,
  hh69Fieldset,
  hh69Legend,
} from "@/components/hh69/admin-cohort-form";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import type { Hh69Settings } from "@/lib/hh69/types";

const STEPS = [
  { short: "ชื่อและจำนวนครั้ง", title: "ชื่อ ลิงก์ และจำนวนครั้ง" },
  { short: "วันงดเรียนและรับสมัคร", title: "วันงดเรียน และช่วงรับสมัคร" },
  { short: "ข้อกำหนด", title: "ข้อกำหนด แล้วสร้าง" },
] as const;

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const fieldsOf = (root: ParentNode | null | undefined) => [...(root?.querySelectorAll<Field>("input, select, textarea") ?? [])];

/**
 * สร้างโครงการ in three steps on one page: 1) ชื่อ ลิงก์ จำนวนครั้ง 2) วันงดเรียน และช่วงรับสมัคร
 * 3) ข้อกำหนด แล้วสร้าง. One form and one submit: the steps only show and hide parts of it, so
 * nothing typed is lost going back and forth. "ถัดไป" checks the fields of the step on screen;
 * "สร้างโครงการ" opens the first step with a problem.
 */
export function Hh69NewProjectForm({ disabled, origin, pageDefaults, returnTo }: { disabled: boolean; origin: string; pageDefaults: Hh69Settings; returnTo: string }) {
  const [step, setStep] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const SaveIcon = appIcons.save;
  const last = STEPS.length - 1;

  const panel = (index: number) => formRef.current?.querySelector(`[data-step="${index}"]`);

  /** Shows `index` and puts its heading in view. */
  const go = (index: number, then?: () => void) => {
    setStep(index);
    // After React has shown the step.
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      then?.();
    }, 0);
  };

  const next = () => {
    const bad = fieldsOf(panel(step)).find((field) => !field.disabled && !field.checkValidity());
    if (bad) {
      bad.reportValidity();
      return;
    }
    go(step + 1);
  };

  return (
    <form
      action={hh69SaveCohort}
      className="grid scroll-mt-24 gap-5"
      ref={formRef}
    >
      <input name="cohortId" type="hidden" value="" />
      <input name="returnTo" type="hidden" value={returnTo} />

      <nav aria-label="ขั้นตอนสร้างโครงการ">
        <ol className="grid grid-cols-3 gap-2">
          {STEPS.map((item, index) => {
            const active = index === step;
            const done = index < step;
            return (
              <li key={item.title}>
                <button
                  aria-current={active ? "step" : undefined}
                  aria-label={`ขั้นที่ ${index + 1} ${item.title}`}
                  className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-center text-xs leading-tight transition sm:flex-row sm:gap-2 sm:text-sm ${
                    active ? "border-brand-600 bg-brand-50 font-semibold text-brand-700" : done ? "border-line bg-white font-medium text-ink-muted hover:border-brand-600" : "border-line bg-canvas text-ink-subtle"
                  }`}
                  disabled={index > step}
                  onClick={() => go(index)}
                  type="button"
                >
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${active ? "bg-brand-600 text-white" : done ? "bg-brand-50 text-brand-600 ring-1 ring-brand-600/30" : "border border-line bg-white"}`}
                  >
                    {done ? <Check aria-hidden="true" className="size-3.5" /> : index + 1}
                  </span>
                  {item.short}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="grid gap-5" data-step={0} hidden={step !== 0}>
        <h2 className="text-h3 font-semibold text-ink">1. {STEPS[0].title}</h2>
        <fieldset className={hh69Fieldset}>
          <legend className={hh69Legend}>โครงการและลิงก์สมัคร</legend>
          <Hh69CohortNameFields cohort={null} disabled={disabled} origin={origin} />
        </fieldset>
        <fieldset className={hh69Fieldset}>
          <legend className={hh69Legend}>คอร์สเรียน</legend>
          <Hh69CohortCourseFields cohort={null} disabled={disabled} />
        </fieldset>
      </div>

      <div className="grid gap-5" data-step={1} hidden={step !== 1}>
        <h2 className="text-h3 font-semibold text-ink">2. {STEPS[1].title}</h2>
        <fieldset className={hh69Fieldset}>
          <legend className={hh69Legend}>วันงดเรียน</legend>
          <Hh69CohortSkipDates cohort={null} disabled={disabled} />
        </fieldset>
        <fieldset className={hh69Fieldset}>
          <legend className={hh69Legend}>ช่วงเปิดรับสมัคร</legend>
          <Hh69CohortWindowFields cohort={null} disabled={disabled} />
        </fieldset>
      </div>

      <div className="grid gap-5" data-step={2} hidden={step !== 2}>
        <h2 className="text-h3 font-semibold text-ink">3. {STEPS[2].title}</h2>
        <fieldset className={hh69Fieldset}>
          <legend className={hh69Legend}>ข้อกำหนด</legend>
          <Hh69CohortTermsFields cohort={null} disabled={disabled} />
        </fieldset>
        <MoreSettings hint="ข้อมูลที่ต้องกรอก ข้อความหน้าสมัคร โครงการทดสอบ">
          <Hh69CohortPageFields cohort={null} disabled={disabled} pageDefaults={pageDefaults} />
        </MoreSettings>
        <Hh69CohortPublishField cohort={null} disabled={disabled} />
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        {step > 0 ? (
          <button className={`${buttonClass("secondary", "lg")} w-full sm:w-fit`} onClick={() => go(step - 1)} type="button">
            <ArrowLeft aria-hidden="true" className="size-4" />
            ย้อนกลับ
          </button>
        ) : (
          <span className="hidden sm:block" />
        )}
        {step < last ? (
          <button className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} onClick={next} type="button">
            ถัดไป: {STEPS[step + 1].short}
            <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        ) : (
          <SubmitButton
            className={`${buttonClass("primary", "lg")} w-full sm:w-fit`}
            disabled={disabled}
            onClick={(event) => {
              // Fields of a hidden step cannot show their message: open that step first.
              const bad = fieldsOf(formRef.current).find((field) => !field.disabled && !field.checkValidity());
              if (!bad) return;
              event.preventDefault();
              const index = Number(bad.closest<HTMLElement>("[data-step]")?.dataset.step ?? step);
              go(index, () => bad.reportValidity());
            }}
            pendingText="กำลังสร้างโครงการ..."
          >
            <SaveIcon aria-hidden="true" className="size-4" />
            สร้างโครงการ
          </SubmitButton>
        )}
      </div>
    </form>
  );
}
