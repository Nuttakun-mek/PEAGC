import { CalendarDays, MapPin, Pencil, UserCheck } from "lucide-react";

import { buttonClass } from "@/components/ui/styles";
import { Hh69SessionsCalendar } from "@/components/hh69/calendar";
import { formatPhone } from "@/lib/display";
import { hh69FieldLabels, type Hh69Step } from "@/lib/hh69/errors";
import { hh69RoundTime, hh69SeatsLeft } from "@/lib/hh69/public";
import { type Hh69Schedule, hh69OrderRounds, hh69RoundEvery, hh69RoundSessions, hh69SeriesRange } from "@/lib/hh69/series";
import { hh69DateChip } from "@/lib/hh69/when";
import type { Hh69Applicant, Hh69AvailabilityRound } from "@/lib/hh69/types";

/** Step 4 ยืนยัน: what will be sent, with shortcuts back to fix it. The bot check sits under it. */
export function Hh69ConfirmSummary({
  applicant,
  onEdit,
  rounds,
  schedule,
}: {
  applicant: Hh69Applicant;
  onEdit: (step: Hh69Step) => void;
  rounds: readonly Hh69AvailabilityRound[];
  schedule: Hh69Schedule;
}) {
  const rows: { label: string; value: string }[] = [
    { label: "ชื่อ-นามสกุล", value: `${applicant.first_name} ${applicant.last_name}` },
    ...(applicant.nickname ? [{ label: hh69FieldLabels.nickname, value: applicant.nickname }] : []),
    { label: hh69FieldLabels.emp_id, value: applicant.emp_id },
    ...(applicant.member_no ? [{ label: hh69FieldLabels.member_no, value: applicant.member_no }] : []),
    { label: hh69FieldLabels.phone, value: formatPhone(applicant.phone) },
    ...(applicant.line_id ? [{ label: hh69FieldLabels.line_id, value: applicant.line_id }] : []),
  ];

  return (
    <div className="grid gap-5">
      <section>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-ink">ผู้สมัคร</h3>
          <button className={`${buttonClass("ghost", "md")} min-h-11`} onClick={() => onEdit(1)} type="button">
            <Pencil className="size-4" aria-hidden="true" />
            แก้ไข
          </button>
        </div>
        <dl className="mt-1 divide-y divide-line rounded-lg border border-line">
          {rows.map((row) => (
            <div className="grid gap-0.5 px-3 py-2 sm:grid-cols-[12rem_1fr] sm:gap-3" key={row.label}>
              <dt className="text-sm font-medium text-ink-muted">{row.label}</dt>
              <dd className="break-words text-base text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-ink">กลุ่มเรียนที่เลือก {rounds.length} กลุ่ม</h3>
          <button className={`${buttonClass("ghost", "md")} min-h-11`} onClick={() => onEdit(3)} type="button">
            <Pencil className="size-4" aria-hidden="true" />
            เปลี่ยนกลุ่ม
          </button>
        </div>
        <ul className="mt-1 grid gap-3">
          {hh69OrderRounds(rounds).map((round) => {
            const sessions = hh69RoundSessions(round, schedule);
            return (
              <li className="rounded-xl border border-brand-600/30 bg-brand-50 px-4 py-3" key={round.id}>
                <p className="text-lg font-semibold text-ink">
                  {hh69RoundEvery(round)} · <span className="tabular-nums">{hh69RoundTime(round)}</span>
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-muted">
                  <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                  {round.coach}
                </p>
                {round.location ? (
                  <p className="flex items-start gap-1.5 text-sm text-ink-muted">
                    <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {round.location}
                  </p>
                ) : null}
                <p className="mt-2 text-sm font-semibold text-brand-700">
                  เรียน <span className="tabular-nums">{sessions.length}</span> ครั้ง · {hh69SeriesRange(sessions)}
                </p>
                <ol aria-label="วันเรียนทุกครั้ง" className="mt-1.5 grid grid-cols-2 gap-1.5 text-sm sm:grid-cols-3">
                  {sessions.map((session) => (
                    <li className="flex items-center gap-1.5 rounded-md bg-white px-2 py-1 tabular-nums ring-1 ring-brand-600/15" key={session.index}>
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[0.6875rem] font-semibold text-white">
                        {session.index}
                      </span>
                      <span className="truncate">{hh69DateChip(session.date)}</span>
                    </li>
                  ))}
                </ol>
                <details className="mt-2">
                  <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-brand-600">
                    <CalendarDays className="size-4" aria-hidden="true" />
                    ดูวันเรียนในปฏิทิน
                  </summary>
                  <div className="mt-1">
                    <Hh69SessionsCalendar endsAt={round.ends_at} sessionCount={schedule.session_count} skipDates={schedule.skip_dates} startsAt={round.starts_at} weekdays={round.weekdays} />
                  </div>
                </details>
                <p className="mt-1 text-sm font-medium tabular-nums text-ink-muted">ตอนนี้เหลือ {hh69SeatsLeft(round)} ที่</p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
