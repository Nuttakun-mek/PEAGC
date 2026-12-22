"use client";

import { CopyPlus, X } from "lucide-react";
import { useRef, useState } from "react";

import { hh69DuplicateCohort } from "@/app/admin/enroll/actions";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass } from "@/components/hh69/admin-ui";
import { Hh69DatePicker } from "@/components/hh69/pickers";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { HH69_SLUG_MAX, HH69_SLUG_MIN, HH69_SLUG_PATTERN, type Hh69CopyKind, hh69NormalizeSlug } from "@/lib/hh69/admin";
import { HH69_PATH } from "@/lib/hh69/types";

type Suggestion = { slug: string; title: string };

const kinds: { description: string; key: Hh69CopyKind; label: string }[] = [
  {
    description: "เผยแพร่ทันที ลองสมัครผ่านลิงก์ของสำเนาได้เหมือนจริง ลิงก์หลัก /enroll ไม่พาคนไปที่นั่น หน้าสมัครมีป้ายโครงการทดสอบ ทดสอบเสร็จแล้วลบทิ้งพร้อมการสมัครทดสอบได้",
    key: "test",
    label: "โครงการทดสอบ",
  },
  {
    description: "ตั้งต้นโครงการถัดไปจากการตั้งค่านี้ ยังไม่เผยแพร่จนกว่าจะเปิดที่แท็บตั้งค่า",
    key: "copy",
    label: "โครงการใหม่",
  },
];

/**
 * "ทำสำเนา" on a project's header: a dialog asking what the copy is for (a test project or a new
 * project), its name and link name (suggested free ones, following the choice until edited) and
 * whether to copy the class groups. Bookings are never copied.
 */
export function Hh69AdminDuplicateButton({
  cohortId,
  cohortTitle,
  defaultKind = "test",
  disabled,
  label = "ทำสำเนา",
  returnTo,
  suggestions,
}: {
  cohortId: string;
  cohortTitle: string;
  /** what the copy is for until staff choose: a test project on a project page, a new one on the new-project page */
  defaultKind?: Hh69CopyKind;
  disabled: boolean;
  /** text of the button that opens the dialog */
  label?: string;
  returnTo: string;
  suggestions: Record<Hh69CopyKind, Suggestion>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Hh69CopyKind>(defaultKind);
  const [title, setTitle] = useState(suggestions[defaultKind].title);
  const [slug, setSlug] = useState(suggestions[defaultKind].slug);
  const [firstDate, setFirstDate] = useState("");
  const [edited, setEdited] = useState({ slug: false, title: false });

  function choose(next: Hh69CopyKind) {
    setKind(next);
    if (!edited.title) setTitle(suggestions[next].title);
    if (!edited.slug) setSlug(suggestions[next].slug);
  }

  return (
    <>
      <button className={`${buttonClass("secondary", "md")} shrink-0`} disabled={disabled} onClick={() => dialogRef.current?.showModal()} type="button">
        <CopyPlus aria-hidden="true" className="size-4" />
        {label}
      </button>
      <dialog
        aria-labelledby="hh69-duplicate-title"
        className="confirm-dialog"
        onClick={(event) => {
          // A click on the backdrop lands on the <dialog> itself.
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        ref={dialogRef}
      >
        <form action={hh69DuplicateCohort} className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <input name="cohortId" type="hidden" value={cohortId} />
          <input name="returnTo" type="hidden" value={returnTo} />

          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <p className="text-base font-semibold text-ink" id="hh69-duplicate-title">
                ทำสำเนาโครงการ
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                {`ใช้การตั้งค่าทั้งหมดของ "${cohortTitle}" (ช่วงเปิดรับ ข้อกำหนด ข้อมูลที่ต้องกรอก ข้อความบนหน้าสมัคร) ไม่คัดลอกรายชื่อผู้สมัคร`}
              </p>
            </div>
            <button aria-label="ปิด" className="-m-2 rounded-lg p-2 text-ink-muted hover:bg-neutral-bg" onClick={() => dialogRef.current?.close()} type="button">
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>

          <div className="grid gap-4 overflow-y-auto px-5 py-4 sm:px-6">
            <fieldset className="grid gap-2">
              <legend className={fieldLabel}>ทำสำเนาเพื่อ</legend>
              {kinds.map((item) => (
                <label className={`${hh69CheckRow} cursor-pointer ${kind === item.key ? "border-brand-600 bg-brand-50" : ""}`} key={item.key}>
                  <input checked={kind === item.key} className={hh69CheckboxClass} name="kind" onChange={() => choose(item.key)} type="radio" value={item.key} />
                  <span>
                    <span className="block">{item.label}</span>
                    <span className="block text-xs font-normal text-ink-subtle">{item.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <label className="block">
              <span className={fieldLabel}>
                ชื่อโครงการใหม่
                <Hh69Required />
              </span>
              <input
                className={fieldInput}
                maxLength={200}
                name="title"
                onChange={(event) => {
                  setTitle(event.target.value);
                  setEdited((current) => ({ ...current, title: true }));
                }}
                required
                value={title}
              />
            </label>

            <label className="block">
              <span className={fieldLabel}>
                ชื่อลิงก์สมัคร
                <Hh69Required />
              </span>
              <input
                autoCapitalize="none"
                autoComplete="off"
                className={fieldInput}
                maxLength={HH69_SLUG_MAX}
                minLength={HH69_SLUG_MIN}
                name="slug"
                onBlur={() => setSlug(hh69NormalizeSlug(slug))}
                onChange={(event) => {
                  setSlug(event.target.value);
                  setEdited((current) => ({ ...current, slug: true }));
                }}
                pattern={HH69_SLUG_PATTERN}
                required
                spellCheck={false}
                title="a–z ตัวเล็ก 0–9 และขีด (-)"
                value={slug}
              />
              <span className={fieldHint}>{`ลิงก์ของสำเนา: ${HH69_PATH}/${hh69NormalizeSlug(slug) || "…"}`}</span>
            </label>

            {kind === "copy" ? (
              <div>
                <span className={fieldLabel}>วันเรียนครั้งแรกของโครงการใหม่</span>
                <div className="mt-1.5">
                  <Hh69DatePicker aria-label="วันเรียนครั้งแรกของโครงการใหม่" clearable name="firstDate" onChange={setFirstDate} value={firstDate} />
                </div>
                <span className={fieldHint}>ทุกกลุ่มเลื่อนตามโดยคงวันในสัปดาห์และเวลาเดิม ช่วงเปิดรับสมัครเลื่อนเท่ากัน เว้นว่าง = ใช้วันเดิม ตรวจวันงดเรียนของปีใหม่อีกครั้งก่อนเผยแพร่</span>
              </div>
            ) : null}

            <label className={hh69CheckRow}>
              <input className={hh69CheckboxClass} defaultChecked name="copyRounds" type="checkbox" />
              <span>
                <span className="block">คัดลอกกลุ่มเรียนทั้งหมด</span>
                <span className="block text-xs font-normal text-ink-subtle">วัน เวลา ผู้สอน สถานที่ และจำนวนที่นั่งเหมือนเดิม ที่นั่งว่างทุกที่</span>
              </span>
            </label>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-line bg-canvas px-5 py-3 sm:flex-row sm:justify-end sm:px-6">
            <button
              className="h-11 rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink-muted transition hover:bg-neutral-bg"
              onClick={() => dialogRef.current?.close()}
              type="button"
            >
              ยกเลิก
            </button>
            <SubmitButton className={buttonClass("primary", "md")} disabled={disabled} pendingText="กำลังทำสำเนา…">
              <CopyPlus aria-hidden="true" className="size-4" />
              {kind === "test" ? "สร้างโครงการทดสอบ" : "ทำสำเนา"}
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
