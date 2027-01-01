"use client";

import { SubmitButton } from "@/components/submit-button";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { useFormAnswer } from "@/components/use-form-answer";
import type { SelectionSlots } from "@/lib/entries/labels";

import { saveSelectionPlaces } from "./actions";

/** How many people each division takes. The first save switches the selection on. */
export function PlacesForm({ divisions, enabled, eventId, slots }: { divisions: string[]; enabled: boolean; eventId: string; slots: SelectionSlots }) {
  const { banner, formRef, onSubmit } = useFormAnswer(saveSelectionPlaces);
  return (
    <form className="grid gap-4" onSubmit={onSubmit} ref={formRef}>
      {banner}
      <input name="eventId" type="hidden" value={eventId} />
      {(divisions.length ? divisions : [""]).map((division) => (
        <fieldset key={division}>
          <legend className="text-sm font-semibold text-ink">{division || "ผู้เล่นทุกคน"}</legend>
          <div className="mt-1.5 grid max-w-sm grid-cols-2 gap-3">
            {(["main", "reserve"] as const).map((place) => (
              <label className="block" key={place}>
                <span className={fieldLabel}>{place === "main" ? "ตัวจริง (คน)" : "ตัวสำรอง (คน)"}</span>
                <input
                  autoComplete="off"
                  className={`${fieldInput} tabular-nums`}
                  defaultValue={slots[division]?.[place] || ""}
                  inputMode="numeric"
                  maxLength={3}
                  name={`${place}:${division}`}
                  placeholder="0"
                />
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <SubmitButton className={`${buttonClass(enabled ? "secondary" : "primary")} w-full sm:w-fit`}>{enabled ? "บันทึกจำนวน" : "เปิดการคัดเลือก"}</SubmitButton>
    </form>
  );
}
