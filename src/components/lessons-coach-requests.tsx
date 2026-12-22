import Link from "next/link";
import { Send, Undo2 } from "lucide-react";

import { cancelCoachRequest, requestCoachChange } from "@/app/coach/actions";
import { formatTimeRange } from "@/components/lesson-slot-table";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { formatThaiDateShort, formatThaiDateTime } from "@/lib/display";
import {
  type CoachRequestRow,
  coachRequestKindLabels,
  coachRequestOutcome,
  coachRequestStatusLabel,
  coachRequestTone,
  describeCoachRequest,
} from "@/lib/lessons/coach-requests";

// Coach portal side of "ขอลา / สลับรอบกับผู้สอนคนอื่น (แอดมินอนุมัติ)": the request form on a round,
// the request status, and the list of the coach's requests on /coach.

type CoachOption = { full_name: string; id: string; nickname: string | null };

const optionLabel = (coach: CoachOption) => (coach.nickname ? `${coach.full_name} (${coach.nickname})` : coach.full_name);

/** One request: kind + status, the round, reason and what happened. */
export function CoachRequestItem({
  demo,
  from,
  names,
  returnTo,
  row,
  showSlot,
}: {
  demo: boolean;
  /** "list" on /coach, "slot" on the round page, "class" in the panel of a project class (where to come back after cancelling) */
  from: "class" | "list" | "slot";
  names: ReadonlyMap<string, string>;
  /** from "class": the page with the class open */
  returnTo?: string;
  row: CoachRequestRow;
  showSlot: boolean;
}) {
  const pending = row.status === "pending";
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={coachRequestTone(row.status)}>
          {coachRequestKindLabels[row.kind]} · {coachRequestStatusLabel(row.status)}
        </StatusBadge>
        {row.kind === "swap" ? <span className="text-base text-ink">{describeCoachRequest(row, names)}</span> : null}
      </div>
      {showSlot && row.slot ? (
        // An approved request hands the round over: it is no longer in this coach's schedule.
        row.status === "approved" ? (
          <p className="text-base font-semibold text-ink">
            {row.slot.title} · {formatThaiDateShort(row.slot.lesson_date)} <span className="tabular-nums">{formatTimeRange(row.slot.start_time, row.slot.end_time)}</span>
          </p>
        ) : (
          <Link className="w-fit text-base font-semibold text-brand-600 underline-offset-4 hover:underline" href={row.session_id ? `/coach?date=${row.slot.lesson_date}&class=${row.session_id}` : `/coach/slots/${row.slot_id}${demo ? "?bypass=admin" : ""}`}>
            {row.slot.title} · {formatThaiDateShort(row.slot.lesson_date)} <span className="tabular-nums">{formatTimeRange(row.slot.start_time, row.slot.end_time)}</span>
          </Link>
        )
      ) : null}
      {row.reason ? <p className="text-base text-ink">เหตุผล: {row.reason}</p> : null}
      <p className="text-sm text-ink-muted">
        {coachRequestOutcome(row, names)} · ส่งเมื่อ {formatThaiDateTime(row.created_at)}
      </p>
      {pending ? (
        <form action={cancelCoachRequest}>
          <input name="requestId" type="hidden" value={row.id} />
          <input name="slotId" type="hidden" value={row.slot_id} />
          <input name="from" type="hidden" value={from} />
          {returnTo ? <input name="returnTo" type="hidden" value={returnTo} /> : null}
          <SubmitButton className={buttonClass("secondary", "md")} disabled={demo} pendingText="กำลังยกเลิก...">
            <Undo2 className="size-4" aria-hidden="true" />
            ยกเลิกคำขอ
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

/** Form on the round page, or in the panel of a project class: leave (reason required) or hand it to another coach. */
export function CoachRequestForm({ coaches, demo, projectClass, slotId }: { coaches: readonly CoachOption[]; demo: boolean; /** slotId is a project class; come back to this page */ projectClass?: { returnTo: string }; slotId: string }) {
  return (
    <form action={requestCoachChange} className="grid gap-4">
      {projectClass ? (
        <>
          <input name="sessionId" type="hidden" value={slotId} />
          <input name="from" type="hidden" value="class" />
          <input name="returnTo" type="hidden" value={projectClass.returnTo} />
        </>
      ) : (
        <input name="slotId" type="hidden" value={slotId} />
      )}
      <fieldset className="grid gap-2">
        <legend className={fieldLabel}>
          ต้องการ<span aria-hidden="true"> *</span>
        </legend>
        <label className="flex min-h-11 items-start gap-3 rounded-lg border border-line px-3 py-2.5 text-base text-ink has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
          <input className="mt-1 size-5 shrink-0 accent-brand-600" defaultChecked name="kind" type="radio" value="leave" />
          <span>
            ขอลา
            <span className="block text-sm text-ink-muted">ชมรมหาผู้สอนแทนหรือยกเลิกรอบ</span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-3 rounded-lg border border-line px-3 py-2.5 text-base text-ink has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
          <input className="mt-1 size-5 shrink-0 accent-brand-600" disabled={!coaches.length} name="kind" type="radio" value="swap" />
          <span>
            ขอให้ผู้สอนคนอื่นสอนแทน
            <span className="block text-sm text-ink-muted">{coaches.length ? "เลือกผู้สอนด้านล่าง ตกลงกันก่อนส่งคำขอ" : "ชมรมยังไม่มีผู้สอนคนอื่น"}</span>
          </span>
        </label>
      </fieldset>
      {coaches.length ? (
        <div>
          <label className={fieldLabel} htmlFor={`swap-coach-${slotId}`}>
            ผู้สอนที่จะสอนแทน
          </label>
          <select className={fieldInputClass("lg")} defaultValue="" id={`swap-coach-${slotId}`} name="targetCoachId">
            <option value="">ไม่ระบุ (ขอลา)</option>
            {coaches.map((coach) => (
              <option key={coach.id} value={coach.id}>
                {optionLabel(coach)}
              </option>
            ))}
          </select>
          <span className={fieldHint}>ใช้เมื่อขอให้ผู้สอนคนอื่นสอนแทน</span>
        </div>
      ) : null}
      <div>
        <label className={fieldLabel} htmlFor={`request-reason-${slotId}`}>
          เหตุผล
        </label>
        <textarea className={fieldTextarea} id={`request-reason-${slotId}`} maxLength={500} name="reason" placeholder="เช่น ลาป่วย ติดประชุม" />
        <span className={fieldHint}>ต้องใส่เมื่อขอลา</span>
      </div>
      <p className="text-sm text-ink-muted">ผู้ดูแลอนุมัติก่อน ระหว่างนี้รอบยังเป็นของคุณ ถ้าเปลี่ยนผู้สอน ผู้เรียนได้รับแจ้งเตือนในแอป</p>
      <SubmitButton className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} disabled={demo} pendingText="กำลังส่งคำขอ...">
        <Send className="size-4" aria-hidden="true" />
        ส่งคำขอ
      </SubmitButton>
    </form>
  );
}
