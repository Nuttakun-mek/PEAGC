"use client";

import { HoleGrid } from "@/components/events-hole-grid";
import { SubmitButton } from "@/components/submit-button";
import { buttonPrimary, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { useFormAnswer } from "@/components/use-form-answer";
import { appIcons } from "@/lib/icons";
import { teeColorLabels, teeColors } from "@/lib/scoring/courses";
import { HOLES } from "@/lib/scoring/engine";

import { saveTee } from "./actions";

export type Tee = {
  color: string | null;
  course_id: string;
  course_rating: number | null;
  id: string;
  name: string;
  par: number[];
  slope_rating: number | null;
  stroke_index: number[];
  yards: number[] | null;
};

const emptyHoles = Array.from({ length: HOLES }, () => null);

/** One tee as its scorecard prints it. `others` = the other tees of the course, to copy par and SI from. */
export function TeeForm({ courseId, disabled, others, tee }: { courseId: string; disabled: boolean; others: Tee[]; tee?: Tee }) {
  const { banner, formRef, onSubmit } = useFormAnswer(saveTee);
  const SaveIcon = appIcons.save;
  return (
    <form className="grid gap-5" onSubmit={onSubmit} ref={formRef}>
      {banner}
      <input name="courseId" type="hidden" value={courseId} />
      {tee ? <input name="teeId" type="hidden" value={tee.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block sm:col-span-2">
          <span className={fieldLabel}>
            ชื่อที
            <span aria-hidden="true" className="ml-0.5 text-danger">*</span>
          </span>
          <input className={fieldInput} defaultValue={tee?.name ?? ""} disabled={disabled} maxLength={60} name="name" placeholder="เช่น ทีขาว" required />
        </label>
        <label className="block">
          <span className={fieldLabel}>สีที</span>
          <select className={fieldInput} defaultValue={tee?.color ?? ""} disabled={disabled} name="color">
            <option value="">ไม่ระบุ</option>
            {teeColors.map((color) => (
              <option key={color} value={color}>{teeColorLabels[color]}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3 sm:col-span-4 sm:max-w-md">
          <label className="block">
            <span className={fieldLabel}>Course rating</span>
            <input className={`${fieldInput} tabular-nums`} defaultValue={tee?.course_rating ?? ""} disabled={disabled} inputMode="decimal" max={90} min={50} name="courseRating" placeholder="เช่น 71.2" step="0.1" type="number" />
          </label>
          <label className="block">
            <span className={fieldLabel}>Slope rating</span>
            <input className={`${fieldInput} tabular-nums`} defaultValue={tee?.slope_rating ?? ""} disabled={disabled} inputMode="numeric" max={155} min={55} name="slopeRating" placeholder="เช่น 125" type="number" />
          </label>
          <span className={`${fieldHint} col-span-2`}>ดูจากสกอร์การ์ดของสนาม ถ้าไม่มีให้เว้นว่าง รอบที่เล่นทีนี้จะยังไม่นับแต้มต่อชมรม</span>
        </div>
      </div>
      <HoleGrid
        copyFrom={others.map((other) => ({ name: other.name, pars: other.par, strokeIndex: other.stroke_index }))}
        disabled={disabled}
        idPrefix={tee ? `tee-${tee.id}` : `new-tee-${courseId}`}
        pars={tee?.par ?? emptyHoles}
        preview
        strokeIndex={tee?.stroke_index ?? emptyHoles}
        yards={tee?.yards ?? emptyHoles}
      />
      <SubmitButton className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled}>
        <SaveIcon className="size-4" aria-hidden="true" />
        {tee ? "บันทึกที" : "เพิ่มที"}
      </SubmitButton>
    </form>
  );
}
