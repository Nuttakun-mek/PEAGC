import { CalendarDays, CalendarX2, Check, Hourglass, MapPin, Repeat, UserCheck } from "lucide-react";

import { StatusBadge } from "@/components/ui/status-badge";
import { formatThaiDateTime, formatThaiDateTimeLong } from "@/lib/display";
import { hh69FormatCountdown } from "@/lib/hh69/clock";
import { type Hh69Phase, type Hh69RoundStatus, hh69RoundTime, hh69SeatsLeft } from "@/lib/hh69/public";
import {
  type Hh69Schedule,
  hh69OrderRounds,
  hh69PerWeekLabel,
  hh69RoundEvery,
  hh69RoundSessions,
  hh69RoundSkipped,
  hh69RoundWeekdays,
  hh69RoundsPerWeek,
  hh69SessionDate,
} from "@/lib/hh69/series";
import type { Hh69AvailabilityRound } from "@/lib/hh69/types";
import { hh69DateChip } from "@/lib/hh69/when";

import styles from "./public-wizard.module.css";

export const HH69_ROUNDS_HEAD_ID = "hh69-rounds-head";
export const hh69RoundDomId = (roundId: string) => `hh69-round-${roundId}`;

/** Why a class group cannot be picked, shown on the card and in the alert when it is tapped. */
export function hh69RoundBlockedReason(status: Hh69RoundStatus) {
  if (status === "full") return "กลุ่มนี้เต็มแล้ว เลือกกลุ่มอื่น";
  if (status === "closed") return "กลุ่มนี้ปิดรับแล้ว เลือกกลุ่มอื่น";
  if (status === "ended") return "ปิดรับสมัครแล้ว";
  return null;
}

function SeatDots({ booked, capacity }: { booked: number; capacity: number }) {
  return (
    <span aria-hidden="true" className="flex max-w-60 flex-wrap gap-1">
      {Array.from({ length: capacity }, (_, index) => (
        <span className={`size-2.5 rounded-full ${index < booked ? "bg-ink-subtle" : "border border-ink-subtle/60 bg-white"}`} key={index} />
      ))}
    </span>
  );
}

function RoundCard({
  flashKey,
  invalid,
  onToggle,
  round,
  schedule,
  selected,
  shakeClass,
  status,
}: {
  flashKey: number;
  invalid: boolean;
  onToggle: (roundId: string) => void;
  round: Hh69AvailabilityRound;
  schedule: Hh69Schedule;
  selected: boolean;
  shakeClass: string;
  status: Hh69RoundStatus;
}) {
  const left = hh69SeatsLeft(round);
  const unavailable = status !== "open";
  const reason = selected ? null : hh69RoundBlockedReason(status);
  const tone = status === "full" ? "danger" : status === "closed" ? "neutral" : left <= Math.max(2, Math.ceil(round.capacity * 0.2)) ? "warning" : "success";
  const badge = status === "full" ? "เต็มแล้ว" : status === "closed" ? "ปิดรับ" : `เหลือ ${left} ที่`;
  const sessions = hh69RoundSessions(round, schedule);
  const skipped = hh69RoundSkipped(round, schedule);
  const first = sessions[0]?.date ?? "";
  const last = sessions[sessions.length - 1]?.date ?? "";

  return (
    <li>
      <button
        aria-disabled={unavailable && !selected ? true : undefined}
        aria-pressed={selected}
        className={`relative block w-full rounded-xl border p-4 text-left transition ${
          selected
            ? "border-brand-600 bg-brand-50 ring-2 ring-brand-600/20"
            : invalid
              ? "border-danger bg-white ring-4 ring-danger/15"
              : unavailable
                ? "border-line bg-canvas"
                : "border-line bg-white hover:border-brand-600"
        } ${shakeClass}`}
        id={hh69RoundDomId(round.id)}
        onClick={() => onToggle(round.id)}
        type="button"
      >
        {flashKey ? <span aria-hidden="true" className={styles.flash} key={flashKey} /> : null}
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className={`block text-h3 font-semibold tabular-nums ${unavailable && !selected ? "text-ink-muted" : "text-ink"}`}>{hh69RoundTime(round)}</span>
            <span className="mt-1 flex items-start gap-1.5 text-sm text-ink">
              <CalendarDays className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span className="tabular-nums">
                เริ่ม <span className="font-semibold">{hh69DateChip(first)}</span>
                <span className="block sm:inline">
                  <span className="hidden sm:inline"> · </span>จบ <span className="font-semibold">{hh69DateChip(last)}</span>
                </span>
              </span>
            </span>
            {skipped.length ? (
              <span className="flex items-start gap-1.5 text-sm text-danger">
                <CalendarX2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                งดเรียน {skipped.map((date) => hh69SessionDate(date)).join(", ")}
              </span>
            ) : null}
            <span className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-muted">
              <UserCheck className="size-4 shrink-0" aria-hidden="true" />
              {round.coach}
            </span>
            {round.location ? (
              <span className="flex items-start gap-1.5 text-sm text-ink-muted">
                <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {round.location}
              </span>
            ) : null}
          </span>
          <span
            aria-hidden="true"
            className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 ${selected ? "border-brand-600 bg-brand-600 text-white" : unavailable ? "border-line bg-canvas" : "border-ink-subtle/60 bg-white"}`}
          >
            {selected ? <Check className="size-4" /> : null}
          </span>
        </span>
        <span className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <SeatDots booked={Math.min(round.booked, round.capacity)} capacity={round.capacity} />
          <StatusBadge tone={tone}>
            <span className="tabular-nums">{badge}</span>
          </StatusBadge>
        </span>
        <span className="sr-only">
          เรียน {sessions.length} ครั้ง สมัครแล้ว {round.booked} จาก {round.capacity} ที่{selected ? " เลือกแล้ว" : ""}
        </span>
        {reason ? <span className="mt-2 block text-sm font-medium text-ink-muted">{reason}</span> : null}
      </button>
    </li>
  );
}

/**
 * Step 3 เลือกกลุ่มเรียน: what the course is (N sessions, once or twice a week), countdown before
 * opening, the class groups by their weekdays with their first and last dates and seats, contact
 * text after closing.
 */
export function Hh69RoundsStep({
  closeAt,
  contactText,
  flash,
  invalidIds,
  maxPerPerson,
  nowMs,
  onToggle,
  openAt,
  phase,
  rounds,
  schedule,
  selected,
  shakeClass,
  statusOf,
}: {
  closeAt: string | null;
  contactText: string;
  flash: Record<string, number>;
  invalidIds: readonly string[];
  maxPerPerson: number;
  nowMs: number;
  onToggle: (roundId: string) => void;
  openAt: string | null;
  phase: Hh69Phase;
  rounds: readonly Hh69AvailabilityRound[];
  schedule: Hh69Schedule;
  selected: readonly string[];
  shakeClass: (domId: string) => string;
  statusOf: (round: Hh69AvailabilityRound) => Hh69RoundStatus;
}) {
  // One section per set of days: "ทุกวันจันทร์", "ทุกวันจันทร์และวันพฤหัสบดี", ...
  const days: { key: string; rounds: Hh69AvailabilityRound[]; title: string }[] = [];
  for (const round of hh69OrderRounds(rounds)) {
    const key = hh69RoundWeekdays(round).join(",");
    const last = days[days.length - 1];
    if (last && last.key === key) last.rounds.push(round);
    else days.push({ key, rounds: [round], title: hh69RoundEvery(round) });
  }
  const perWeek = hh69RoundsPerWeek(rounds);
  const headInvalid = invalidIds.includes(HH69_ROUNDS_HEAD_ID);
  const ended = phase === "after" || phase === "closed";

  return (
    <div>
      <div className="rounded-xl border border-brand-600/20 bg-brand-50 px-4 py-3">
        <p className="flex items-center gap-2 text-base font-semibold text-brand-700">
          <Repeat aria-hidden="true" className="size-5 shrink-0" />
          คอร์สนี้เรียน <span className="tabular-nums">{schedule.session_count}</span> ครั้ง{perWeek ? ` ${hh69PerWeekLabel(perWeek)}` : ""}
        </p>
        <p className="mt-1 text-sm text-ink">
          เลือก<strong>กลุ่มเรียน</strong> {maxPerPerson > 1 ? `ได้สูงสุด ${maxPerPerson} กลุ่ม` : "1 กลุ่ม"} = วันและเวลาที่คุณจะมาเรียนทุกสัปดาห์จนครบ{" "}
          {schedule.session_count} ครั้ง ไม่ต้องจองทีละครั้ง
        </p>
      </div>

      <div
        className={`mt-3 rounded-lg border px-4 py-3 ${headInvalid ? "border-danger ring-4 ring-danger/15" : phase === "before" ? "border-brand-600/30" : "border-line"} ${
          phase === "before" ? "bg-brand-50" : ended ? "bg-canvas" : "bg-white"
        } ${shakeClass(HH69_ROUNDS_HEAD_ID)}`}
        id={HH69_ROUNDS_HEAD_ID}
        tabIndex={-1}
      >
        {phase === "before" && openAt ? (
          <>
            <p className="flex items-center gap-1.5 text-sm font-medium text-brand-600">
              <Hourglass className="size-4" aria-hidden="true" />
              เปิดรับในอีก
            </p>
            <p className="text-display font-semibold tabular-nums text-brand-600" suppressHydrationWarning>
              {hh69FormatCountdown(Date.parse(openAt) - nowMs)}
            </p>
            <p className="text-sm text-ink-muted">
              เปิดรับ {formatThaiDateTimeLong(openAt)} · ดูกลุ่มเรียนไว้ก่อนได้ ถึงเวลาแล้วปุ่มเลือกจะใช้ได้เองโดยไม่ต้องโหลดหน้าใหม่
            </p>
          </>
        ) : ended ? (
          <>
            <p className="text-h3 font-semibold text-ink">ปิดรับสมัครแล้ว</p>
            {contactText.trim() ? <p className="mt-1 whitespace-pre-line text-base text-ink-muted">{contactText}</p> : null}
          </>
        ) : (
          <p className="text-base text-ink">
            เลือกแล้ว <span className="font-semibold tabular-nums">{selected.length}</span> จาก{" "}
            <span className="font-semibold tabular-nums">{maxPerPerson}</span> กลุ่ม
            {closeAt ? <span className="block text-sm text-ink-muted">ปิดรับ {formatThaiDateTime(closeAt)}</span> : null}
          </p>
        )}
      </div>

      {rounds.length ? (
        <div className="mt-4 grid gap-5">
          {days.map(({ key, rounds: dayRounds, title }) => (
            <section aria-label={title} key={key}>
              <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
                <span aria-hidden="true" className="h-4 w-1 rounded-full bg-brand-600" />
                {title}
              </h3>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {dayRounds.map((round) => {
                  const id = hh69RoundDomId(round.id);
                  return (
                    <RoundCard
                      flashKey={flash[round.id] ?? 0}
                      invalid={invalidIds.includes(id)}
                      key={round.id}
                      onToggle={onToggle}
                      round={round}
                      schedule={schedule}
                      selected={selected.includes(round.id)}
                      shakeClass={shakeClass(id)}
                      status={statusOf(round)}
                    />
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-base text-ink-muted">โครงการนี้ยังไม่มีกลุ่มเรียน</p>
      )}
    </div>
  );
}
