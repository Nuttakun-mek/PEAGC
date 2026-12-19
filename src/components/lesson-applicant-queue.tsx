import Link from "next/link";
import { Check, Link2, X } from "lucide-react";

import { decideApplicantLink } from "@/app/admin/members/applicant-actions";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { type ApplicantChecks, type ApplicantLink, applicantCheckLabels, maskPhone } from "@/lib/lessons/applicant-links";

/** ✓ / ✗ chips showing which details of the application match the member. */
export function ApplicantCheckChips({ checks }: { checks: ApplicantChecks }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {applicantCheckLabels.map(([key, label]) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${checks[key] ? "bg-success-bg text-success" : "bg-neutral-bg text-ink-subtle"}`}
          key={key}
        >
          {checks[key] ? <Check className="size-3" aria-hidden="true" /> : <X className="size-3" aria-hidden="true" />}
          {label}
          <span className="sr-only">{checks[key] ? " ตรงกัน" : " ไม่ตรงกัน"}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * Admin members page: lesson applications that partly match a newly approved member (employee
 * code or phone, but not everything). Staff confirm the match or reject it; nothing is linked
 * automatically from here.
 */
export function LessonApplicantQueue({ disabled, rows, suffix }: { disabled: boolean; rows: ApplicantLink[]; suffix: string }) {
  if (!rows.length) return null;
  return (
    <section aria-labelledby="applicant-queue-title" className="mt-6 scroll-mt-24 rounded-xl border border-info/25 bg-white p-5 shadow-card" id="applicant-queue">
      <div className="flex items-start gap-3">
        <Link2 className="mt-0.5 size-5 shrink-0 text-info" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 font-semibold text-ink" id="applicant-queue-title">
            รอจับคู่ผู้สมัครเรียน <span className="tabular-nums">{rows.length}</span> รายการ
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            ผู้สมัครเรียนที่สมัครก่อนเป็นสมาชิก ซึ่งข้อมูลตรงกับสมาชิกใหม่บางส่วน กรุณาตรวจสอบแล้วยืนยันหรือปฏิเสธการจับคู่
          </p>
          <ul className="mt-3 grid gap-3">
            {rows.map((row) => {
              const applicant = row.applicant;
              const applicantName = [applicant.first_name, applicant.last_name].filter(Boolean).join(" ");
              return (
                <li className="grid gap-3 rounded-lg border border-line p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center" key={row.id}>
                  <div className="min-w-0 text-sm">
                    <p className="text-xs font-medium text-ink-subtle">สมาชิก</p>
                    <Link className="font-semibold text-ink hover:text-brand-600 hover:underline" href={`/admin/members/${row.member_id}${suffix}#lesson-applications`}>
                      {row.members?.full_name ?? "สมาชิก"}
                    </Link>
                    {row.members?.member_code ? <span className="ml-1 tabular-nums text-ink-muted">{row.members.member_code}</span> : null}
                  </div>
                  <div className="min-w-0 text-sm">
                    <p className="text-xs font-medium text-ink-subtle">ผู้สมัครเรียน · {applicant.cohort_title ?? "-"}</p>
                    <p className="font-semibold text-ink">
                      {applicantName || "-"}
                      {applicant.nickname ? <span className="font-normal text-ink-muted"> ({applicant.nickname})</span> : null}
                    </p>
                    <p className="tabular-nums text-ink-muted">
                      รหัสพนักงาน {applicant.emp_id ?? "-"} · {maskPhone(applicant.phone)} · สมัครเมื่อ {formatThaiDateShort(applicant.booked_at)}
                    </p>
                    <div className="mt-1.5">
                      <ApplicantCheckChips checks={row.checks} />
                    </div>
                  </div>
                  <form action={decideApplicantLink} className="flex flex-wrap gap-2 lg:justify-end">
                    <input name="linkId" type="hidden" value={row.id} />
                    <button className={buttonClass("primary", "sm")} disabled={disabled} name="decision" type="submit" value="link">
                      <Check className="size-4" aria-hidden="true" />
                      ยืนยันจับคู่
                    </button>
                    <button className={buttonClass("secondary", "sm")} disabled={disabled} name="decision" type="submit" value="reject">
                      ไม่ใช่คนเดียวกัน
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
