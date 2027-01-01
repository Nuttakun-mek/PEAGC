import { GraduationCap, NotebookPen, UserRound } from "lucide-react";

import { CLUB_NAME } from "@/components/brand";
import { CourseCertificateButton } from "@/components/course-certificate-button";
import { formatThaiDateShort } from "@/lib/display";
import { certificateDates } from "@/lib/hh69/certificate-image";
import { type CourseSummary, certificateFileName, progressText } from "@/lib/hh69/learner-summary";

/** A bar under "เรียนแล้ว 6 จาก 10 ครั้ง" while the course runs. */
export function CourseProgress({ summary }: { summary: CourseSummary }) {
  return (
    <div
      aria-label={progressText(summary)}
      aria-valuemax={summary.required}
      aria-valuemin={0}
      aria-valuenow={Math.min(summary.came, summary.required)}
      className="mt-2 h-2 overflow-hidden rounded-full bg-brand-50"
      role="progressbar"
    >
      <div className="h-full rounded-full bg-brand-600" style={{ width: `${summary.percent}%` }} />
    </div>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-white px-3 py-2">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="text-h3 font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  );
}

/** "สรุปผลการเรียน": what the course came to once it is over, and the certificate. */
export function CourseSummaryCard({ learnerName, preview = false, summary, title }: { learnerName: string | null; preview?: boolean; summary: CourseSummary; title: string }) {
  const dates = certificateDates(summary.firstAt, summary.lastAt);
  return (
    <div className="mt-3 grid gap-3 rounded-lg bg-brand-50 px-4 py-3" data-testid="course-summary">
      <p className="flex items-center gap-2 text-base font-semibold text-ink">
        <GraduationCap aria-hidden="true" className="size-5 shrink-0 text-brand-600" />
        เรียนจบคอร์สแล้ว
      </p>
      {dates ? <p className="-mt-2 text-sm text-ink-muted">{dates}</p> : null}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Figure label="มาเรียน" value={summary.onTime} />
        <Figure label="มาสาย" value={summary.late} />
        <Figure label="ขาด" value={summary.absent} />
        <Figure label="ได้คาบชดเชย" value={summary.makeupGranted} />
      </dl>
      {summary.cancelledLate ? <p className="text-sm text-ink-muted">ยกเลิกเลยกำหนด {summary.cancelledLate} คาบ (นับเป็นคาบที่ใช้สิทธิ์แล้ว)</p> : null}
      {summary.coaches.length ? (
        <p className="flex items-start gap-1.5 text-sm text-ink">
          <UserRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-muted" />
          <span>ผู้สอน {summary.coaches.join(", ")}</span>
        </p>
      ) : null}
      {summary.notes.length ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-base font-semibold text-brand-600">
            <NotebookPen aria-hidden="true" className="size-4 shrink-0" />
            บันทึกจากผู้สอน {summary.notes.length} ครั้ง
          </summary>
          <ol className="grid gap-2 pb-1">
            {summary.notes.map((item) => (
              <li className="rounded-lg bg-white px-3 py-2 text-sm" key={item.at}>
                <span className="font-medium text-ink-muted">{formatThaiDateShort(item.at)}</span>
                <p className="whitespace-pre-line text-ink">{item.note}</p>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {learnerName ? (
        <CourseCertificateButton
          fileName={certificateFileName(summary.lastAt)}
          input={{ clubName: CLUB_NAME, came: summary.came, coaches: summary.coaches, firstAt: summary.firstAt, lastAt: summary.lastAt, name: learnerName, preview, project: title, required: summary.required }}
        />
      ) : null}
    </div>
  );
}
