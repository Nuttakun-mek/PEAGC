"use client";

import { CalendarPlus } from "lucide-react";

import { hh69CreateMakeupSession } from "@/app/admin/enroll/session-actions";
import { CreateDrawer } from "@/components/create-drawer";
import { SubmitButton } from "@/components/submit-button";
import { DateField, TimeRangeField } from "@/components/ui/date-fields";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { hh69DateChip } from "@/lib/hh69/when";
import type { Hh69Coach } from "@/lib/hh69/sessions";

/** "+ คาบสำรอง" of one day in the class schedule: the make-up form in the side panel, on that day. */
export function Hh69MakeupButton({ coaches, cohortId, day, version }: { coaches: Hh69Coach[]; cohortId: string; day: string; version: number }) {
  return (
    <CreateDrawer failed={false} hint="แล้วเพิ่มผู้เรียนที่มีสิทธิ์คงเหลือเข้าคาบ" label="คาบสำรอง" size="sm" title={`เปิดคาบสำรอง ${hh69DateChip(day)}`} variant="ghost" version={version}>
      <form action={hh69CreateMakeupSession} className="grid gap-4">
        <input name="cohortId" type="hidden" value={cohortId} />
        <DateField defaultValue={day} label="วันที่" name="date" required />
        <TimeRangeField defaultStart="10:00" />
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4">
          <label className="block">
            <span className={fieldLabel}>ที่นั่ง (คน)</span>
            <input className={`${fieldInput} tabular-nums`} defaultValue={2} inputMode="numeric" max={20} min={1} name="capacity" required type="number" />
          </label>
          <label className="block">
            <span className={fieldLabel}>ผู้สอน</span>
            <select className={fieldInput} defaultValue={coaches.length === 1 ? coaches[0].id : ""} name="coachId">
              <option value="">ไม่ระบุ</option>
              {coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.nickname || coach.full_name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className={fieldLabel}>สถานที่ (ถ้าต่างจากเดิม)</span>
          <input className={fieldInput} maxLength={120} name="location" />
        </label>
        <SubmitButton className={`${buttonClass("primary")} w-full sm:w-fit`}>
          <CalendarPlus className="size-4" aria-hidden="true" /> เปิดคาบสำรอง
        </SubmitButton>
      </form>
    </CreateDrawer>
  );
}
