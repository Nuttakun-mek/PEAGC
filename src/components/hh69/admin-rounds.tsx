import { CalendarDays, Lock, LockOpen, MapPin, UserCheck } from "lucide-react";
import Link from "next/link";

import { hh69DeleteRound, hh69SaveRound, hh69SetRoundOpen } from "@/app/admin/enroll/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { CreatePanel } from "@/components/create-panel";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass, hh69SectionTitle } from "@/components/hh69/admin-ui";
import { Hh69GroupWhen } from "@/components/hh69/admin-when";
import { Hh69CopyTextButton, Hh69MoveButton, Hh69MoveProvider } from "@/components/hh69/admin-roster";
import { Hh69SessionsCalendar } from "@/components/hh69/calendar";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonPrimary, card, fieldHint, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { HH69_MAX_CAPACITY, HH69_MIN_CAPACITY, hh69AdminRoundLabel, hh69ApplicantName, hh69BangkokClock, hh69BangkokDate, hh69SeatPercent } from "@/lib/hh69/admin";
import {
  type Hh69Schedule,
  hh69OrderRounds,
  hh69PerWeekLabel,
  hh69RoundEvery,
  hh69RoundSessions,
  hh69RoundSkipped,
  hh69RoundWeekdays,
  hh69SeriesSummary,
  hh69SessionDate,
} from "@/lib/hh69/series";
import { type Hh69ApplicantMember, hh69InviteText, hh69MemberState } from "@/lib/hh69/project-flow";
import type { Hh69Booking, Hh69Round } from "@/lib/hh69/types";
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
        aria-label={`สมัครแล้ว ${round.booked} จาก ${round.capacity} ที่นั่ง`}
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
            รับได้
            <Hh69Required />
          </span>
          <span className="relative mt-1.5 block max-w-44">
            <input
              className={`${fieldInputClass("md", { margin: false })} max-w-none pr-10 tabular-nums`}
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
          {round && round.booked > 0 ? <span className={fieldHint}>สมัครแล้ว {round.booked} คน ตั้งต่ำกว่านี้ไม่ได้</span> : null}
        </label>
      </div>
      <label className={hh69CheckRow}>
        <input className={hh69CheckboxClass} defaultChecked={round?.is_open ?? true} disabled={disabled} name="isOpen" type="checkbox" />
        <span>เปิดรับสมัครกลุ่มนี้</span>
      </label>
    </>
  );
}

/** Add (round = null) or edit one class group: when it meets (calendar + times), coach, place, seats. */
function GroupForm({
  cohortId,
  disabled,
  returnTo,
  round,
  schedule,
}: {
  cohortId: string;
  disabled: boolean;
  returnTo: string;
  round: Hh69Round | null;
  schedule: Hh69Schedule;
}) {
  const SaveIcon = appIcons.save;
  return (
    <form action={hh69SaveRound} className="grid gap-5">
      <input name="cohortId" type="hidden" value={cohortId} />
      <input name="roundId" type="hidden" value={round?.id ?? ""} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <Hh69GroupWhen
        defaultDate={round ? hh69BangkokDate(round.starts_at) : ""}
        defaultEnd={round ? hh69BangkokClock(round.ends_at) : ""}
        defaultStart={round ? hh69BangkokClock(round.starts_at) : ""}
        defaultWeekdays={round ? hh69RoundWeekdays(round) : []}
        disabled={disabled}
        sessionCount={schedule.session_count}
        skipDates={schedule.skip_dates}
      />
      <CoachPlaceSeats disabled={disabled} round={round} />
      <button className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled} type="submit">
        <SaveIcon className="size-4" aria-hidden="true" />
        {round ? "บันทึกกลุ่มเรียน" : "เพิ่มกลุ่มเรียน"}
      </button>
    </form>
  );
}

/** กลุ่มเรียน tab: the class groups of one cohort (each meets weekly, N times) and the add form. */
export function Hh69AdminRounds({
  bookingCounts,
  bookings,
  cohortId,
  disabled,
  members,
  projectTitle,
  returnTo,
  rounds,
  schedule,
  signUpUrl,
}: {
  /** All bookings per group, cancelled included (null when that read failed). */
  bookingCounts: Map<string, number> | null;
  bookings: Hh69Booking[];
  cohortId: string;
  disabled: boolean;
  /** Member behind each application; null when that could not be read (no status is shown then). */
  members: Map<string, Hh69ApplicantMember> | null;
  projectTitle: string;
  returnTo: string;
  rounds: Hh69Round[];
  schedule: Hh69Schedule;
  /** Membership sign-up page, for the invitation text. */
  signUpUrl: string;
}) {
  const EditIcon = appIcons.edit;
  const DeleteIcon = appIcons.delete;
  const ordered = hh69OrderRounds(rounds);
  const coaches = [...new Set(rounds.map((round) => round.coach).filter(Boolean))];
  const locations = [...new Set(rounds.map((round) => round.location).filter(Boolean))];
  const learnersOf = new Map<string, Hh69Booking[]>();
  for (const booking of bookings) {
    if (booking.cancelled_at || booking.anonymized_at) continue;
    learnersOf.set(booking.round_id, [...(learnersOf.get(booking.round_id) ?? []), booking]);
  }
  const groups = ordered.map((round) => ({
    free: Math.max(0, round.capacity - round.booked),
    id: round.id,
    // Two terms can share a weekday and time, so the first date is part of the name.
    label: `${hh69AdminRoundLabel(round)} เริ่ม ${hh69SessionDate(hh69BangkokDate(round.starts_at))}`,
    learners: (learnersOf.get(round.id) ?? []).map((booking) => ({ id: booking.id, name: hh69ApplicantName(booking) })),
  }));
  const invite = hh69InviteText(projectTitle, signUpUrl);

  return (
    <Hh69MoveProvider groups={groups} returnTo={returnTo}>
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

      <p className={`${card} flex items-start gap-3 text-sm text-ink`}>
        <CalendarDays aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-600" />
        <span>
          โครงการนี้เรียน <strong className="tabular-nums">{schedule.session_count}</strong> ครั้ง · <strong>กลุ่มเรียน</strong> 1 กลุ่ม = วันและเวลาที่มาเรียนทุกสัปดาห์
          เช่น &quot;ทุกวันจันทร์ 17:00–18:30 น.&quot; (สัปดาห์ละครั้ง) หรือ &quot;ทุกวันจันทร์และวันพฤหัสบดี&quot; (สัปดาห์ละ 2 ครั้ง จบเร็วขึ้นครึ่งหนึ่ง)
          ผู้สมัครเลือกกลุ่ม แล้วได้ที่นั่งครบทั้ง {schedule.session_count} ครั้ง
          {schedule.skip_dates.length ? ` · มีวันงดเรียน ${schedule.skip_dates.length} วัน (ตั้งที่แท็บตั้งค่าโครงการ)` : ""}
        </span>
      </p>

      <section className="rounded-xl border border-line bg-white shadow-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
          <h2 className={hh69SectionTitle}>
            กลุ่มเรียน <span className="tabular-nums">{rounds.length}</span> กลุ่ม
          </h2>
          <p className="text-sm text-ink-muted">ปิดรับกลุ่มที่ไม่ใช้แทนการลบ ถ้ามีคนเคยสมัครแล้ว</p>
        </div>
        {ordered.length ? (
          <ul className="divide-y divide-line">
            {ordered.map((round) => {
              const state = hh69RoundState(round);
              const history = bookingCounts?.get(round.id) ?? 0;
              const sessions = hh69RoundSessions(round, schedule);
              const skipped = hh69RoundSkipped(round, schedule);
              return (
                <li className="grid gap-3 px-5 py-4" id={`round-${round.id}`} key={round.id}>
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-ink">
                          {hh69RoundEvery(round)} ·{" "}
                          <span className="tabular-nums">
                            {hh69BangkokClock(round.starts_at)}–{hh69BangkokClock(round.ends_at)} น.
                          </span>
                        </span>
                        <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                      </p>
                      <p className="mt-0.5 text-sm tabular-nums text-ink">
                        {hh69PerWeekLabel(hh69RoundWeekdays(round).length)} · {hh69SeriesSummary(sessions)}
                      </p>
                      {skipped.length ? (
                        <p className="text-xs text-danger">งดเรียน {skipped.map((date) => hh69SessionDate(date, { year: true })).join(", ")}</p>
                      ) : null}
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <UserCheck aria-hidden="true" className="size-4" />
                          {round.coach}
                        </span>
                        {round.location ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin aria-hidden="true" className="size-4" />
                            {round.location}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <Hh69SeatBar round={round} />
                  </div>
                  {learnersOf.get(round.id)?.length ? (
                    <ul aria-label="ผู้เรียนในกลุ่ม" className="grid gap-x-4 rounded-lg bg-canvas px-3 py-1 md:grid-cols-2">
                      {learnersOf.get(round.id)?.map((booking) => {
                        const state = members ? hh69MemberState(members.get(booking.id)) : null;
                        return (
                          <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5" key={booking.id}>
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                              <span className="font-medium text-ink">{hh69ApplicantName(booking)}</span>
                              {state?.memberId ? (
                                <Link className="underline-offset-4 hover:underline" href={`/admin/members/${state.memberId}`}>
                                  <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                                </Link>
                              ) : state ? (
                                <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                              ) : null}
                            </span>
                            <span className="flex flex-wrap items-center">
                              {state && !state.memberId ? <Hh69CopyTextButton className={buttonClass("ghost", "sm")} label="คัดลอกคำชวน" text={invite} /> : null}
                              <Hh69MoveButton bookingId={booking.id} disabled={disabled} name={hh69ApplicantName(booking)} />
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <details className="open:basis-full">
                      <summary className={`${buttonClass("secondary", "sm")} w-fit cursor-pointer list-none`}>
                        <CalendarDays className="size-4" aria-hidden="true" />
                        ปฏิทินวันเรียน
                      </summary>
                      <div className="mt-3">
                        <Hh69SessionsCalendar
                          endsAt={round.ends_at}
                          sessionCount={schedule.session_count}
                          skipDates={schedule.skip_dates}
                          startsAt={round.starts_at}
                          weekdays={round.weekdays}
                        />
                      </div>
                    </details>
                    <details className="open:basis-full">
                      <summary className={`${buttonClass("secondary", "sm")} w-fit cursor-pointer list-none`}>
                        <EditIcon className="size-4" aria-hidden="true" />
                        แก้ไข
                      </summary>
                      <div className="mt-3 rounded-lg border border-line bg-canvas p-4">
                        <GroupForm cohortId={cohortId} disabled={disabled} returnTo={returnTo} round={round} schedule={schedule} />
                      </div>
                    </details>
                    <form action={hh69SetRoundOpen}>
                      <input name="roundId" type="hidden" value={round.id} />
                      <input name="open" type="hidden" value={round.is_open ? "0" : "1"} />
                      <input name="returnTo" type="hidden" value={returnTo} />
                      <button className={buttonClass("secondary", "sm")} disabled={disabled} type="submit">
                        {round.is_open ? <Lock className="size-4" aria-hidden="true" /> : <LockOpen className="size-4" aria-hidden="true" />}
                        {round.is_open ? "ปิดรับกลุ่มนี้" : "เปิดรับกลุ่มนี้"}
                      </button>
                    </form>
                    {history > 0 ? (
                      <span className="text-xs text-ink-subtle">ลบไม่ได้ มีประวัติการสมัคร {history} รายการ</span>
                    ) : (
                      <form action={hh69DeleteRound}>
                        <input name="roundId" type="hidden" value={round.id} />
                        <input name="returnTo" type="hidden" value={returnTo} />
                        <ConfirmSubmitButton
                          className={buttonClass("danger", "sm")}
                          confirmLabel="ลบกลุ่มเรียน"
                          disabled={disabled}
                          message={`ลบกลุ่ม${hh69AdminRoundLabel(round)} (${round.coach})`}
                          title="ลบกลุ่มเรียน"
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
          <p className="px-5 py-6 text-sm text-ink-muted">โครงการนี้ยังไม่มีกลุ่มเรียน เพิ่มกลุ่มแรกได้ด้านล่าง</p>
        )}
      </section>

      <CreatePanel defaultOpen={!rounds.length} hint="แตะวันเรียนครั้งแรกในปฏิทิน แล้วเลือกเวลา" title="เพิ่มกลุ่มเรียน">
        <GroupForm cohortId={cohortId} disabled={disabled} returnTo={returnTo} round={null} schedule={schedule} />
      </CreatePanel>
    </div>
    </Hh69MoveProvider>
  );
}
