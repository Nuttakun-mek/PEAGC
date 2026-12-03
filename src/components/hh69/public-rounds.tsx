import { Check, Hourglass, MapPin, UserCheck } from "lucide-react";

import { StatusBadge } from "@/components/ui/status-badge";
import { formatThaiDateLong, formatThaiDateTime, formatThaiDateTimeLong } from "@/lib/display";
import { hh69FormatCountdown } from "@/lib/hh69/clock";
import { hh69BangkokDay, type Hh69Phase, type Hh69RoundStatus, hh69RoundTime, hh69SeatsLeft } from "@/lib/hh69/public";
import type { Hh69AvailabilityRound } from "@/lib/hh69/types";

import styles from "./public-wizard.module.css";

export const HH69_ROUNDS_HEAD_ID = "hh69-rounds-head";
export const hh69RoundDomId = (roundId: string) => `hh69-round-${roundId}`;

/** Why a round cannot be picked, shown on the card and in the alert when it is tapped. */
export function hh69RoundBlockedReason(status: Hh69RoundStatus) {
  if (status === "full") return "รอบนี้เต็มแล้ว เลือกรอบอื่น";
  if (status === "closed") return "รอบนี้ปิดรับแล้ว เลือกรอบอื่น";
  if (status === "ended") return "ปิดรับสมัครแล้ว";
  return null;
}

function SeatDots({ booked, capacity }: { booked: number; capacity: number }) {
  return (
    <span aria-hidden="true" className="flex max-w-[15rem] flex-wrap gap-1">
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
  selected,
  shakeClass,
  status,
}: {
  flashKey: number;
  invalid: boolean;
  onToggle: (roundId: string) => void;
  round: Hh69AvailabilityRound;
  selected: boolean;
  shakeClass: string;
  status: Hh69RoundStatus;
}) {
  const left = hh69SeatsLeft(round);
  const unavailable = status !== "open";
  const reason = selected ? null : hh69RoundBlockedReason(status);
  const tone = status === "full" ? "danger" : status === "closed" ? "neutral" : left <= Math.max(2, Math.ceil(round.capacity * 0.2)) ? "warning" : "success";
  const badge = status === "full" ? "เต็มแล้ว" : status === "closed" ? "ปิดรับ" : `เหลือ ${left} ที่`;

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
          จองแล้ว {round.booked} จาก {round.capacity} ที่{selected ? " เลือกแล้ว" : ""}
        </span>
        {reason ? <span className="mt-2 block text-sm font-medium text-ink-muted">{reason}</span> : null}
      </button>
    </li>
  );
}

/** Step 3 เลือกรอบ: countdown before opening, the rounds by day, seats as dots, contact text after closing. */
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
  selected: readonly string[];
  shakeClass: (domId: string) => string;
  statusOf: (round: Hh69AvailabilityRound) => Hh69RoundStatus;
}) {
  const days: { day: string; rounds: Hh69AvailabilityRound[] }[] = [];
  for (const round of rounds) {
    const day = hh69BangkokDay(round.starts_at);
    const last = days[days.length - 1];
    if (last && last.day === day) last.rounds.push(round);
    else days.push({ day, rounds: [round] });
  }
  const headInvalid = invalidIds.includes(HH69_ROUNDS_HEAD_ID);
  const ended = phase === "after" || phase === "closed";

  return (
    <div>
      <div
        className={`rounded-lg border px-4 py-3 ${headInvalid ? "border-danger ring-4 ring-danger/15" : phase === "before" ? "border-brand-600/30" : "border-line"} ${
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
              เปิดจอง {formatThaiDateTimeLong(openAt)} · ดูรอบไว้ก่อนได้ ถึงเวลาแล้วปุ่มเลือกรอบจะใช้ได้เองโดยไม่ต้องโหลดหน้าใหม่
            </p>
          </>
        ) : ended ? (
          <>
            <p className="text-h3 font-semibold text-ink">ปิดรับสมัครแล้ว</p>
            {contactText.trim() ? <p className="mt-1 whitespace-pre-line text-base text-ink-muted">{contactText}</p> : null}
          </>
        ) : (
          <p className="text-base text-ink">
            เลือกได้ <span className="font-semibold tabular-nums">{maxPerPerson}</span> รอบ · เลือกแล้ว{" "}
            <span className="font-semibold tabular-nums">{selected.length}</span> รอบ
            {closeAt ? <span className="block text-sm text-ink-muted">ปิดรับ {formatThaiDateTime(closeAt)}</span> : null}
          </p>
        )}
      </div>

      {rounds.length ? (
        <div className="mt-4 grid gap-5">
          {days.map(({ day, rounds: dayRounds }) => (
            <section aria-label={formatThaiDateLong(day)} key={day}>
              <h3 className="text-base font-semibold text-ink">{formatThaiDateLong(day)}</h3>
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
        <p className="mt-4 text-base text-ink-muted">รุ่นนี้ยังไม่มีรอบเรียน</p>
      )}
    </div>
  );
}
