import { CalendarPlus, CopyPlus, Lock, LockOpen } from "lucide-react";

import { hh69BulkAddRounds, hh69DeleteRound, hh69DuplicateRoundAction, hh69SaveRound, hh69SetRoundOpen } from "@/app/admin/half-half-69/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { CreatePanel } from "@/components/create-panel";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass, hh69SectionTitle } from "@/components/hh69/admin-ui";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonPrimary, card, fieldHint, fieldInput, fieldInputClass, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { HH69_MAX_CAPACITY, HH69_MIN_CAPACITY, hh69BangkokClock, hh69BangkokDate, hh69SeatPercent } from "@/lib/hh69/admin";
import type { Hh69Round } from "@/lib/hh69/types";
import { appIcons } from "@/lib/icons";

const COACH_LIST = "hh69-coach-options";
const LOCATION_LIST = "hh69-location-options";

export function hh69RoundState(round: Pick<Hh69Round, "booked" | "capacity" | "is_open">) {
  if (!round.is_open) return { bar: "bg-neutral/60", label: "ปิดรับ", tone: "neutral" as const };
  if (round.booked >= round.capacity) return { bar: "bg-warning", label: "เต็ม", tone: "warning" as const };
  return { bar: "bg-info", label: "เปิดรับ", tone: "info" as const };
}

/** Seats taken out of capacity, as a bar with the numbers next to it. */
export function Hh69SeatBar({ round }: { round: Pick<Hh69Round, "booked" | "capacity" | "is_open"> }) {
  const state = hh69RoundState(round);
  return (
    <div className="flex items-center gap-3">
      <div
        aria-label={`จองแล้ว ${round.booked} จาก ${round.capacity} ที่นั่ง`}
        aria-valuemax={round.capacity}
        aria-valuemin={0}
        aria-valuenow={round.booked}
        className="h-2.5 min-w-20 flex-1 overflow-hidden rounded-full bg-neutral-bg"
        role="meter"
      >
        <div className={`h-full rounded-full ${state.bar}`} style={{ width: `${hh69SeatPercent(round)}%` }} />
      </div>
      <span className="w-14 shrink-0 text-right text-sm font-semibold tabular-nums text-ink">
        {round.booked}/{round.capacity}
      </span>
    </div>
  );
}

function RoundFields({ disabled, round }: { disabled: boolean; round: Hh69Round | null }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className={fieldLabel}>
            วันที่
            <Hh69Required />
          </span>
          <input className={fieldInput} defaultValue={round ? hh69BangkokDate(round.starts_at) : ""} disabled={disabled} name="date" required type="date" />
        </label>
        <label className="block">
          <span className={fieldLabel}>
            เวลาเริ่ม
            <Hh69Required />
          </span>
          <input className={fieldInput} defaultValue={round ? hh69BangkokClock(round.starts_at) : ""} disabled={disabled} name="startTime" required step={900} type="time" />
        </label>
        <label className="block">
          <span className={fieldLabel}>
            เวลาเลิก
            <Hh69Required />
          </span>
          <input className={fieldInput} defaultValue={round ? hh69BangkokClock(round.ends_at) : ""} disabled={disabled} name="endTime" required step={900} type="time" />
        </label>
      </div>
      <CoachPlaceSeats disabled={disabled} round={round} />
    </>
  );
}

function CoachPlaceSeats({ disabled, round }: { disabled: boolean; round: Hh69Round | null }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem]">
        <label className="block">
          <span className={fieldLabel}>
            ผู้สอน
            <Hh69Required />
          </span>
          <input className={fieldInput} defaultValue={round?.coach ?? ""} disabled={disabled} list={COACH_LIST} maxLength={120} name="coach" required />
        </label>
        <label className="block">
          <span className={fieldLabel}>สถานที่</span>
          <input className={fieldInput} defaultValue={round?.location ?? ""} disabled={disabled} list={LOCATION_LIST} maxLength={200} name="location" />
        </label>
        <label className="block">
          <span className={fieldLabel}>
            ที่นั่ง
            <Hh69Required />
          </span>
          <span className="relative mt-1.5 block">
            <input
              className={`${fieldInputClass("md", { margin: false })} pr-10 tabular-nums`}
              defaultValue={round?.capacity ?? ""}
              disabled={disabled}
              inputMode="numeric"
              max={HH69_MAX_CAPACITY}
              min={round ? Math.max(HH69_MIN_CAPACITY, round.booked) : HH69_MIN_CAPACITY}
              name="capacity"
              required
              type="number"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">คน</span>
          </span>
          {round && round.booked > 0 ? <span className={fieldHint}>จองแล้ว {round.booked} คน ตั้งต่ำกว่านี้ไม่ได้</span> : null}
        </label>
      </div>
      <label className={hh69CheckRow}>
        <input className={hh69CheckboxClass} defaultChecked={round?.is_open ?? true} disabled={disabled} name="isOpen" type="checkbox" />
        <span>เปิดรับรอบนี้</span>
      </label>
    </>
  );
}

function RoundForm({ cohortId, disabled, returnTo, round }: { cohortId: string; disabled: boolean; returnTo: string; round: Hh69Round | null }) {
  const SaveIcon = appIcons.save;
  return (
    <form action={hh69SaveRound} className="grid gap-4">
      <input name="cohortId" type="hidden" value={cohortId} />
      <input name="roundId" type="hidden" value={round?.id ?? ""} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <RoundFields disabled={disabled} round={round} />
      <button className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled} type="submit">
        <SaveIcon className="size-4" aria-hidden="true" />
        {round ? "บันทึกรอบ" : "เพิ่มรอบ"}
      </button>
    </form>
  );
}

function BulkForm({ cohortId, disabled, returnTo }: { cohortId: string; disabled: boolean; returnTo: string }) {
  return (
    <form action={hh69BulkAddRounds} className="grid gap-4">
      <input name="cohortId" type="hidden" value={cohortId} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <label className="block">
          <span className={fieldLabel}>
            วันแรก
            <Hh69Required />
          </span>
          <input className={fieldInput} disabled={disabled} name="date" required type="date" />
        </label>
        <label className="block">
          <span className={fieldLabel}>ทำซ้ำทุกสัปดาห์</span>
          <span className="relative mt-1.5 block">
            <input
              className={`${fieldInputClass("md", { margin: false })} pr-16 tabular-nums`}
              defaultValue={1}
              disabled={disabled}
              inputMode="numeric"
              max={12}
              min={1}
              name="weeks"
              type="number"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">สัปดาห์</span>
          </span>
          <span className={fieldHint}>1 = เฉพาะวันแรก</span>
        </label>
      </div>
      <label className="block">
        <span className={fieldLabel}>
          ช่วงเวลา
          <Hh69Required />
        </span>
        <textarea className={fieldTextarea} disabled={disabled} name="ranges" placeholder={"08:00-10:00\n10:00-12:00"} required rows={4} />
        <span className={fieldHint}>บรรทัดละหนึ่งช่วง เช่น 08:00-10:00</span>
      </label>
      <CoachPlaceSeats disabled={disabled} round={null} />
      <button className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled} type="submit">
        <CalendarPlus className="size-4" aria-hidden="true" />
        เพิ่มหลายรอบ
      </button>
    </form>
  );
}

/** รอบ tab: rounds of one cohort with edit / duplicate +7 days / open-close / delete, and the add forms. */
export function Hh69AdminRounds({
  bookingCounts,
  cohortId,
  disabled,
  returnTo,
  rounds,
}: {
  /** All bookings per round, cancelled included (null when that read failed). */
  bookingCounts: Map<string, number> | null;
  cohortId: string;
  disabled: boolean;
  returnTo: string;
  rounds: Hh69Round[];
}) {
  const EditIcon = appIcons.edit;
  const DeleteIcon = appIcons.delete;
  const coaches = [...new Set(rounds.map((round) => round.coach).filter(Boolean))];
  const locations = [...new Set(rounds.map((round) => round.location).filter(Boolean))];

  return (
    <div className="mt-6 grid gap-4">
      <datalist id={COACH_LIST}>
        {coaches.map((coach) => (
          <option key={coach} value={coach} />
        ))}
      </datalist>
      <datalist id={LOCATION_LIST}>
        {locations.map((location) => (
          <option key={location} value={location} />
        ))}
      </datalist>

      <section className="rounded-xl border border-line bg-white shadow-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
          <h2 className={hh69SectionTitle}>
            รอบเรียน <span className="tabular-nums">{rounds.length}</span> รอบ
          </h2>
          <p className="text-sm text-ink-muted">ปิดรับรอบที่ไม่ใช้แทนการลบ ถ้ามีคนเคยจองแล้ว</p>
        </div>
        {rounds.length ? (
          <ul className="divide-y divide-line">
            {rounds.map((round) => {
              const state = hh69RoundState(round);
              const history = bookingCounts?.get(round.id) ?? 0;
              return (
                <li className="grid gap-3 px-5 py-4" id={`round-${round.id}`} key={round.id}>
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">
                          {formatThaiDateShort(round.starts_at)} · <span className="tabular-nums">{hh69BangkokClock(round.starts_at)}–{hh69BangkokClock(round.ends_at)} น.</span>
                        </span>
                        <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                      </p>
                      <p className="mt-0.5 text-sm text-ink-muted">
                        {round.coach}
                        {round.location ? ` · ${round.location}` : ""}
                      </p>
                    </div>
                    <Hh69SeatBar round={round} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <details className="open:basis-full">
                      <summary className={`${buttonClass("secondary", "sm")} w-fit cursor-pointer list-none`}>
                        <EditIcon className="size-4" aria-hidden="true" />
                        แก้ไข
                      </summary>
                      <div className="mt-3 rounded-lg border border-line bg-canvas p-4">
                        <RoundForm cohortId={cohortId} disabled={disabled} returnTo={returnTo} round={round} />
                      </div>
                    </details>
                    <form action={hh69DuplicateRoundAction}>
                      <input name="roundId" type="hidden" value={round.id} />
                      <input name="returnTo" type="hidden" value={returnTo} />
                      <button className={buttonClass("secondary", "sm")} disabled={disabled} type="submit">
                        <CopyPlus className="size-4" aria-hidden="true" />
                        ทำซ้ำ +7 วัน
                      </button>
                    </form>
                    <form action={hh69SetRoundOpen}>
                      <input name="roundId" type="hidden" value={round.id} />
                      <input name="open" type="hidden" value={round.is_open ? "0" : "1"} />
                      <input name="returnTo" type="hidden" value={returnTo} />
                      <button className={buttonClass("secondary", "sm")} disabled={disabled} type="submit">
                        {round.is_open ? <Lock className="size-4" aria-hidden="true" /> : <LockOpen className="size-4" aria-hidden="true" />}
                        {round.is_open ? "ปิดรับรอบนี้" : "เปิดรับรอบนี้"}
                      </button>
                    </form>
                    {history > 0 ? (
                      <span className="text-xs text-ink-subtle">ลบไม่ได้ มีประวัติการจอง {history} รายการ</span>
                    ) : (
                      <form action={hh69DeleteRound}>
                        <input name="roundId" type="hidden" value={round.id} />
                        <input name="returnTo" type="hidden" value={returnTo} />
                        <ConfirmSubmitButton
                          className={buttonClass("danger", "sm")}
                          confirmLabel="ลบรอบ"
                          disabled={disabled}
                          message={`ลบรอบ ${formatThaiDateShort(round.starts_at)} ${hh69BangkokClock(round.starts_at)}–${hh69BangkokClock(round.ends_at)} น. (${round.coach})`}
                          title="ลบรอบเรียน"
                        >
                          <DeleteIcon className="size-4" aria-hidden="true" />
                          ลบ
                        </ConfirmSubmitButton>
                      </form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-ink-muted">รุ่นนี้ยังไม่มีรอบเรียน เพิ่มรอบแรกได้ที่ &quot;เพิ่มรอบ&quot; ด้านล่าง</p>
        )}
      </section>

      <CreatePanel defaultOpen={!rounds.length} hint="ทีละรอบ" title="เพิ่มรอบ">
        <RoundForm cohortId={cohortId} disabled={disabled} returnTo={returnTo} round={null} />
      </CreatePanel>
      <CreatePanel hint="หลายช่วงเวลาในวันเดียว ทำซ้ำทุกสัปดาห์ได้" title="เพิ่มหลายรอบ">
        <BulkForm cohortId={cohortId} disabled={disabled} returnTo={returnTo} />
      </CreatePanel>
      <p className={`${card} text-sm text-ink-muted`}>
        ลดที่นั่งให้ต่ำกว่าจำนวนคนที่จองแล้วไม่ได้ · ปิดรับรอบแล้วคนที่จองไว้ยังอยู่ครบ · ทำซ้ำ +7 วัน ได้รอบใหม่ที่เปิดรับและยังไม่มีคนจอง
      </p>
    </div>
  );
}
