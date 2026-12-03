import { MapPin, Pencil, UserCheck } from "lucide-react";

import { buttonClass } from "@/components/ui/styles";
import { formatPhone, formatThaiDateLong } from "@/lib/display";
import { hh69FieldLabels, type Hh69Step } from "@/lib/hh69/errors";
import { hh69RoundTime, hh69SeatsLeft } from "@/lib/hh69/public";
import type { Hh69Applicant, Hh69AvailabilityRound } from "@/lib/hh69/types";

/** Step 4 ยืนยัน: what will be sent, with shortcuts back to fix it. The bot check sits under it. */
export function Hh69ConfirmSummary({
  applicant,
  onEdit,
  rounds,
}: {
  applicant: Hh69Applicant;
  onEdit: (step: Hh69Step) => void;
  rounds: readonly Hh69AvailabilityRound[];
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
          <h3 className="text-base font-semibold text-ink">รอบที่เลือก {rounds.length} รอบ</h3>
          <button className={`${buttonClass("ghost", "md")} min-h-11`} onClick={() => onEdit(3)} type="button">
            <Pencil className="size-4" aria-hidden="true" />
            เปลี่ยนรอบ
          </button>
        </div>
        <ul className="mt-1 grid gap-2">
          {rounds.map((round) => (
            <li className="rounded-lg border border-brand-600/30 bg-brand-50 px-3 py-2.5" key={round.id}>
              <p className="text-base font-semibold text-ink">
                {formatThaiDateLong(round.starts_at)} · <span className="tabular-nums">{hh69RoundTime(round)}</span>
              </p>
              <p className="flex items-center gap-1.5 text-sm text-ink-muted">
                <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                {round.coach}
              </p>
              {round.location ? (
                <p className="flex items-start gap-1.5 text-sm text-ink-muted">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {round.location}
                </p>
              ) : null}
              <p className="mt-1 text-sm font-medium tabular-nums text-ink-muted">ตอนนี้เหลือ {hh69SeatsLeft(round)} ที่</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
