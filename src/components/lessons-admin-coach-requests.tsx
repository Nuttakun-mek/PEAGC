import Link from "next/link";
import { AlertTriangle, Check, ChevronDown, X } from "lucide-react";

import { hh69SetClassCoach } from "@/app/admin/enroll/session-actions";
import { assignLessonSlotCoach, decideCoachRequest } from "@/app/admin/lessons/coach-request-actions";
import { formatTimeRange } from "@/components/lesson-slot-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiDateShort, formatThaiDateTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { coachLabel } from "@/lib/lessons/admin";
import {
  type CoachQueue,
  type CoachRequestRow,
  coachRequestKindLabels,
  coachRequestStatusLabel,
  coachRequestTone,
  describeCoachRequest,
  learnersToNotify,
} from "@/lib/lessons/coach-requests";
import type { LessonCoach } from "@/lib/lessons/types";

// "คำขอจากผู้สอน" on the calendar tab: coach leave / swap requests waiting for a decision and the
// rounds left without a coach after an approved leave. The same decision form sits in the round's
// side panel (CoachRequestPanelNotice).

type Coach = Pick<LessonCoach, "full_name" | "id" | "nickname" | "status">;

function coachNames(coaches: readonly Coach[]) {
  return new Map(coaches.map((coach) => [coach.id, coachLabel(coach)]));
}

function RoundLine({ row }: { row: CoachRequestRow }) {
  if (!row.slot) return null;
  return (
    <p className="text-sm text-ink">
      <span className="font-semibold">{row.slot.title}</span> · {formatThaiDateShort(row.slot.lesson_date)}{" "}
      <span className="tabular-nums">{formatTimeRange(row.slot.start_time, row.slot.end_time)}</span>
      {row.slot.venue ? <span className="text-ink-muted"> · {row.slot.venue}</span> : null}
    </p>
  );
}

/** Approve (optionally with another coach) or reject one pending request. */
export function CoachRequestDecisionForm({
  coaches,
  disabled,
  returnTo,
  row,
}: {
  coaches: readonly Coach[];
  disabled: boolean;
  returnTo: string;
  row: CoachRequestRow;
}) {
  const options = coaches.filter((coach) => coach.status === "active" && coach.id !== row.coach_id);
  const learners = learnersToNotify(row.slot);
  const fieldId = `coach-request-${row.id}`;
  return (
    <form action={decideCoachRequest} className="grid gap-3">
      <input name="requestId" type="hidden" value={row.id} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={fieldLabel} htmlFor={`${fieldId}-coach`}>
            ผู้สอนที่รับรอบนี้ (ถ้าอนุมัติ)
          </label>
          <select className={fieldInputClass("sm")} defaultValue={row.kind === "swap" ? (row.target_coach_id ?? "") : ""} disabled={disabled} id={`${fieldId}-coach`} name="coachId">
            {row.kind === "leave" ? <option value="">ยังไม่มีผู้สอนแทน (หาภายหลัง)</option> : null}
            {options.map((coach) => (
              <option key={coach.id} value={coach.id}>
                {coachLabel(coach)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={fieldLabel} htmlFor={`${fieldId}-note`}>
            หมายเหตุถึงผู้สอน
          </label>
          <input className={fieldInputClass("sm")} disabled={disabled} id={`${fieldId}-note`} maxLength={500} name="note" placeholder="ไม่บังคับ" />
        </div>
      </div>
      {learners ? (
        <p className="text-sm text-ink-muted">
          {row.session_id ? `ผู้เรียน ${learners} คน เมื่อเปลี่ยนผู้สอน คนที่เป็นสมาชิกได้รับแจ้งในแอป คนที่ยังไม่สมัครต้องโทรบอก` : `ผู้เรียน ${learners} คนจะได้รับแจ้งเตือนในแอปเมื่อเปลี่ยนผู้สอน`}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button className={buttonClass("primary", "sm")} disabled={disabled} name="decision" type="submit" value="approve">
          <Check className="size-4" aria-hidden="true" />
          อนุมัติ
        </button>
        <button className={buttonClass("danger", "sm")} disabled={disabled} name="decision" type="submit" value="reject">
          <X className="size-4" aria-hidden="true" />
          ไม่อนุมัติ
        </button>
      </div>
    </form>
  );
}

/** Pick a coach for a round whose coach is on leave. */
export function AssignCoachForm({ coaches, disabled, returnTo, row }: { coaches: readonly Coach[]; disabled: boolean; returnTo: string; row: CoachRequestRow }) {
  const options = coaches.filter((coach) => coach.status === "active" && coach.id !== row.coach_id);
  const AssignIcon = appIcons.coach;
  return (
    <form action={row.session_id ? hh69SetClassCoach : assignLessonSlotCoach} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <input name={row.session_id ? "sessionId" : "slotId"} type="hidden" value={row.slot_id} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <div className="min-w-0 flex-1">
        <label className={fieldLabel} htmlFor={`assign-${row.id}`}>
          ผู้สอนแทน<span aria-hidden="true"> *</span>
        </label>
        <select className={fieldInputClass("sm")} defaultValue="" disabled={disabled || !options.length} id={`assign-${row.id}`} name="coachId" required>
          <option disabled value="">
            {options.length ? "เลือกผู้สอน" : "ยังไม่มีผู้สอนคนอื่น"}
          </option>
          {options.map((coach) => (
            <option key={coach.id} value={coach.id}>
              {coachLabel(coach)}
            </option>
          ))}
        </select>
      </div>
      <button className={`${buttonClass("primary", "sm")} w-fit`} disabled={disabled || !options.length} type="submit">
        <AssignIcon className="size-4" aria-hidden="true" />
        ให้สอนรอบนี้
      </button>
    </form>
  );
}

function RequestHeader({ names, row }: { names: Map<string, string>; row: CoachRequestRow }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge tone={coachRequestTone(row.status)}>{coachRequestKindLabels[row.kind]} · {coachRequestStatusLabel(row.status)}</StatusBadge>
      <p className="text-sm font-semibold text-ink">{names.get(row.coach_id) ?? "ผู้สอน"}</p>
      <p className="text-sm text-ink-muted">{describeCoachRequest(row, names)}</p>
    </div>
  );
}

/** One request on one line; a tap opens the decision form, so the calendar stays in view. */
function RequestItem({ children, summary }: { children: React.ReactNode; summary: React.ReactNode }) {
  return (
    <details className="group/request">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-5 py-2.5 transition hover:bg-canvas [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{summary}</div>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-subtle transition group-open/request:rotate-180" />
      </summary>
      <div className="grid gap-3 px-5 pb-4 pt-1">{children}</div>
    </details>
  );
}

export function LessonsAdminCoachRequests({
  bypass,
  coaches,
  queue,
  returnTo,
  slotHref,
}: {
  bypass: boolean;
  coaches: readonly Coach[];
  queue: CoachQueue;
  returnTo: string;
  /** the round or project class of a request, opened in the calendar */
  slotHref: (row: CoachRequestRow, date: string) => string;
}) {
  if (!queue.pending.length && !queue.needsCoach.length) return null;
  const names = coachNames(coaches);
  const CoachIcon = appIcons.coach;
  const count = queue.pending.length + queue.needsCoach.length;

  return (
    <section aria-labelledby="coach-requests-title" className="scroll-mt-24 rounded-xl border border-warning/30 bg-white shadow-card" id="coach-requests">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        <CoachIcon className="size-5 text-warning" aria-hidden="true" />
        <h2 className="text-h3 font-semibold text-ink" id="coach-requests-title">
          คำขอจากผู้สอน {count} รายการ
        </h2>
      </div>
      <ul className="divide-y divide-line">
        {queue.needsCoach.map((row) => (
          <li key={row.id}>
            <RequestItem
              summary={
                <>
                  <StatusBadge tone="danger">ต้องหาผู้สอนแทน</StatusBadge>
                  <RoundLine row={row} />
                </>
              }
            >
            <p className="text-sm text-ink-muted">
              {names.get(row.coach_id) ?? "ผู้สอนเดิม"} ลาแล้ว{row.reason ? ` (${row.reason})` : ""}
              {learnersToNotify(row.slot) ? ` · ผู้เรียน ${learnersToNotify(row.slot)} คน` : " · ยังไม่มีผู้จอง"}
            </p>
            <AssignCoachForm coaches={coaches} disabled={bypass} returnTo={returnTo} row={row} />
            {row.slot ? (
              <Link className="w-fit text-sm font-semibold text-brand-600 underline-offset-4 hover:underline" href={slotHref(row, row.slot.lesson_date)} scroll={false}>
                {row.session_id ? "เปิดคาบนี้" : "เปิดรอบนี้ (ยกเลิกรอบได้ที่นี่)"}
              </Link>
            ) : null}
            </RequestItem>
          </li>
        ))}
        {queue.pending.map((row) => (
          <li key={row.id}>
            <RequestItem summary={<RequestHeader names={names} row={row} />}>
            <div className="grid gap-1">
              <RoundLine row={row} />
              {row.reason ? <p className="text-sm text-ink">เหตุผล: {row.reason}</p> : null}
              <p className="text-xs text-ink-subtle">ส่งคำขอ {formatThaiDateTime(row.created_at)}</p>
            </div>
            <CoachRequestDecisionForm coaches={coaches} disabled={bypass} returnTo={returnTo} row={row} />
            {row.slot ? (
              <Link className="w-fit text-sm font-semibold text-brand-600 underline-offset-4 hover:underline" href={slotHref(row, row.slot.lesson_date)} scroll={false}>
                ดูรายชื่อผู้เรียนรอบนี้
              </Link>
            ) : null}
            </RequestItem>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Top of the round's side panel: the pending request (with the decision form) or "needs a coach". */
export function CoachRequestPanelNotice({
  bypass,
  coaches,
  returnTo,
  row,
  state,
}: {
  bypass: boolean;
  coaches: readonly Coach[];
  returnTo: string;
  row: CoachRequestRow;
  state: "pending" | "needs_coach";
}) {
  const names = coachNames(coaches);
  if (state === "needs_coach") {
    return (
      <div className="grid gap-3 rounded-xl border border-danger/30 bg-danger-bg p-4">
        <p className="flex items-start gap-2 text-sm font-semibold text-danger">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          รอบนี้ยังไม่มีผู้สอน: {names.get(row.coach_id) ?? "ผู้สอนเดิม"} ลา{row.reason ? ` (${row.reason})` : ""}
        </p>
        <AssignCoachForm coaches={coaches} disabled={bypass} returnTo={returnTo} row={row} />
        <p className="text-sm text-ink-muted">
          {row.session_id ? "หาผู้สอนไม่ได้ ยกเลิกคาบได้ในหน้าโครงการ (ลิงก์ด้านล่าง)" : 'หาผู้สอนไม่ได้ ใช้ปุ่ม "ยกเลิกรอบ" ด้านบน'} ผู้เรียนได้สิทธิ์คืนและได้รับแจ้งเตือน
        </p>
      </div>
    );
  }
  return (
    <div className="grid gap-3 rounded-xl border border-warning/30 bg-warning-bg p-4">
      <RequestHeader names={names} row={row} />
      {row.reason ? <p className="text-sm text-ink">เหตุผล: {row.reason}</p> : null}
      <CoachRequestDecisionForm coaches={coaches} disabled={bypass} returnTo={returnTo} row={row} />
    </div>
  );
}
