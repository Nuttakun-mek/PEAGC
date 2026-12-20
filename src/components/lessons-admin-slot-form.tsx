"use client";

import { useState } from "react";

import { createLessonSlot } from "@/app/admin/lessons/actions";
import { OpenNowOption, Required, RescheduleFields, SchemaField, TargetFields, UnitInput } from "@/components/lessons-admin-fields";
import { LessonsAdminCoachPicker, LessonsAdminVenuePicker, type PickerCoach, type PickerVenue } from "@/components/lessons-admin-pickers";
import { SubmitButton } from "@/components/submit-button";
import { DateField, TimeRangeField } from "@/components/ui/date-fields";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { type AdminLessonProgram, type AdminLessonSlot, suggestedCapacity } from "@/lib/lessons/admin";
import type { BookingPhase } from "@/lib/lessons/booking";

export type SlotFormProps = {
  action?: (formData: FormData) => Promise<void>;
  /** Create form only: current member booking window, to offer opening it with the new round. */
  booking?: { openAt: string | null; phase: BookingPhase };
  coaches: PickerCoach[];
  cutoffHours?: number;
  /** Create form only: date and time of the calendar cell that was tapped. */
  defaults?: { date?: string; start?: string };
  disabled?: boolean;
  programs: AdminLessonProgram[];
  returnTo?: string;
  slot?: AdminLessonSlot;
  v2: boolean;
  venues: PickerVenue[];
};

/**
 * One round: add (from a calendar cell, special or make-up rounds) or edit. Asks for the course,
 * the day and time, the coach and the seats; the coach, the venue and the seats start from the
 * course, and everything that is rarely changed sits under "ตั้งค่าเพิ่มเติม".
 */
export function SlotForm({ action = createLessonSlot, booking, coaches, cutoffHours, defaults, disabled, programs, returnTo, slot, v2, venues }: SlotFormProps) {
  const [programId, setProgramId] = useState(slot?.program_id ?? programs[0]?.id ?? "");
  const program = programs.find((item) => item.id === programId);
  const courseVenue = slot ? null : venues.find((venue) => venue.id === program?.default_venue_id && venue.status === "active");
  const [capacity, setCapacity] = useState<number | "">(slot?.capacity ?? suggestedCapacity(courseVenue));
  const SaveIcon = appIcons.save;
  const seatsTaken = slot?.seats_taken ?? null;

  const pickProgram = (id: string) => {
    setProgramId(id);
    if (slot) return;
    const venue = venues.find((item) => item.id === programs.find((entry) => entry.id === id)?.default_venue_id);
    if (venue) setCapacity(suggestedCapacity(venue));
  };

  return (
    <form action={action} className="@container grid gap-4">
      <SchemaField v2={v2} />
      {slot ? <input name="slotId" type="hidden" value={slot.id} /> : null}
      {returnTo ? <input name="returnTo" type="hidden" value={returnTo} /> : null}

      {programs.length > 1 ? (
        <label className="block">
          <span className={fieldLabel}>คอร์ส<Required /></span>
          <select className={fieldInput} disabled={disabled} name="programId" onChange={(event) => pickProgram(event.target.value)} required value={programId}>
            {programs.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <input name="programId" type="hidden" value={programId} />
          <p className="text-sm text-ink-muted">
            คอร์ส <span className="font-semibold text-ink">{program?.name ?? "ยังไม่มีคอร์ส"}</span>
          </p>
        </>
      )}

      <div className="grid gap-4 @lg:grid-cols-[13rem_minmax(0,1fr)]">
        <DateField defaultValue={slot?.lesson_date ?? defaults?.date} disabled={disabled} label="วันที่" name="lessonDate" required />
        <TimeRangeField defaultEnd={slot?.end_time} defaultStart={slot?.start_time ?? defaults?.start} disabled={disabled} />
      </div>

      <div className="grid gap-4 @md:grid-cols-[minmax(0,1fr)_9rem]">
        {v2 ? (
          <LessonsAdminCoachPicker
            coaches={coaches}
            currentLabel={slot?.coach_name}
            defaultCoachId={slot ? slot.coach_id : program?.default_coach_id}
            defaultCoachName={slot ? (slot.coach_id ? "" : slot.coach_name) : program?.default_coach_id ? "" : program?.coach_name}
            disabled={disabled}
            key={slot ? "coach" : `coach-${programId}`}
          />
        ) : (
          <label className="block">
            <span className={fieldLabel}>ผู้สอน</span>
            <input className={fieldInput} defaultValue={slot?.coach_name ?? program?.coach_name ?? ""} disabled={disabled} name="coachName" />
          </label>
        )}
        <label className="block">
          <span className={fieldLabel}>ที่นั่ง (คน)<Required /></span>
          <input
            className={`${fieldInput} tabular-nums`}
            disabled={disabled}
            inputMode="numeric"
            min={Math.max(1, seatsTaken ?? 1)}
            name="capacity"
            onChange={(event) => setCapacity(event.target.value ? Number(event.target.value) : "")}
            required
            type="number"
            value={capacity}
          />
          {seatsTaken ? <span className={fieldHint}>ได้ที่นั่งแล้ว {seatsTaken} คน ลดต่ำกว่านี้ไม่ได้</span> : null}
        </label>
      </div>

      <MoreSettings hint="ชื่อรอบ สถานที่ คิวสำรอง สถานะ">
        <label className="block">
          <span className={fieldLabel}>ชื่อรอบที่สมาชิกเห็น</span>
          <input className={fieldInput} defaultValue={slot?.title ?? ""} disabled={disabled} maxLength={120} name="title" placeholder={`เว้นว่าง = ${program?.name ?? "ชื่อคอร์ส"}`} />
        </label>
        {v2 ? (
          <LessonsAdminVenuePicker
            capacity={capacity || undefined}
            currentLabel={slot?.venue}
            defaultBay={slot?.bay_label}
            defaultVenueId={slot ? slot.venue_id : courseVenue?.id}
            defaultVenueText={slot?.venue_id ? "" : slot?.venue}
            disabled={disabled}
            key={slot ? "venue" : `venue-${programId}`}
            onChange={(value) => {
              if (!slot && value.venueId) setCapacity(value.suggested);
            }}
            venues={venues}
          />
        ) : (
          <label className="block">
            <span className={fieldLabel}>สถานที่</span>
            <input className={fieldInput} defaultValue={slot?.venue ?? ""} disabled={disabled} name="venue" />
          </label>
        )}
        <div className="grid gap-4 @md:grid-cols-2">
          <UnitInput
            defaultValue={slot?.waitlist_capacity ?? 3}
            disabled={disabled}
            hint={slot?.waitlist_count ? `อยู่ในคิวสำรอง ${slot.waitlist_count} คน` : undefined}
            label="คิวสำรอง"
            min={String(slot?.waitlist_count ?? 0)}
            name="waitlistCapacity"
            unit="คน"
          />
          <label className="block">
            <span className={fieldLabel}>สถานะ</span>
            <select className={fieldInput} defaultValue={slot?.status ?? "open"} disabled={disabled} name="status">
              <option value="open">เปิดจอง</option>
              <option value="draft">ฉบับร่าง (สมาชิกยังไม่เห็น)</option>
              <option value="closed">ปิดรับ</option>
              <option value="completed">จบแล้ว</option>
              {slot?.status === "cancelled" ? <option value="cancelled">ยกเลิกแล้ว</option> : null}
            </select>
          </label>
        </div>
        <label className="block">
          <span className={fieldLabel}>หมายเหตุ</span>
          <input className={fieldInput} defaultValue={slot?.note ?? ""} disabled={disabled} name="note" />
        </label>
        <RescheduleFields cutoffHours={cutoffHours} disabled={disabled} slot={slot} />
        <TargetFields disabled={disabled} slot={slot} />
      </MoreSettings>

      {!slot && booking ? <OpenNowOption disabled={disabled} openAt={booking.openAt} phase={booking.phase} /> : null}
      <SubmitButton className={`${buttonClass("primary")} w-full @md:w-fit`} disabled={disabled || !programs.length} pendingText="กำลังบันทึก...">
        <SaveIcon className="size-4" aria-hidden="true" />
        {slot ? "บันทึกการแก้ไข" : "เพิ่มรอบนี้"}
      </SubmitButton>
    </form>
  );
}
