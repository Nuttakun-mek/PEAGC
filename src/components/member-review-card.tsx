import { Check, Link2, X } from "lucide-react";

import { approveMember } from "@/app/admin/members/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { RESERVED_CODES_LIST_ID } from "@/components/member-code-reservations";
import { MemberReviewType } from "@/components/member-type-fields";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatPhone, formatThaiDateShort } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { MEMBER_CODE_INPUT_PATTERN } from "@/lib/membership/member-code";
import type { MemberType } from "@/lib/membership/member-type";
import type { MemberReview, ReviewVerdict } from "@/lib/membership/review";
import type { StatusTone } from "@/lib/status";

const SaveIcon = appIcons.save;

export const reviewVerdictLabels: Record<ReviewVerdict, string> = {
  check: "มีจุดต้องตรวจ",
  external: "บุคคลภายนอก",
  ready: "ข้อมูลตรงกัน พร้อมอนุมัติ",
  unmatched: "ไม่พบข้อมูลเดิมให้เทียบ",
};

const verdictTones: Record<ReviewVerdict, StatusTone> = { check: "warning", external: "info", ready: "success", unmatched: "neutral" };

type Fact = { label: string; ok?: boolean; value: string | null | undefined };

/** One source: its facts, each marked when it was compared with what the applicant typed. */
function Source({ children, facts, title }: { children?: React.ReactNode; facts: Fact[]; title: string }) {
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-line bg-white p-3">
      <h4 className="text-xs font-semibold text-ink-subtle">{title}</h4>
      <dl className="mt-2 grid grow content-start gap-1.5 text-sm">
        {facts.map((fact) => (
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-2" key={fact.label}>
            <dt className="text-ink-subtle">{fact.label}</dt>
            <dd className={`flex min-w-0 items-baseline gap-1 break-words ${fact.ok === false ? "font-semibold text-warning" : "text-ink"}`}>
              <span className="min-w-0">{fact.value || "-"}</span>
              {fact.ok === undefined ? null : fact.ok ? (
                <Check aria-label="ตรงกัน" className="size-3.5 shrink-0 self-center text-success" role="img" />
              ) : (
                <X aria-label="ไม่ตรงกัน" className="size-3.5 shrink-0 self-center text-warning" role="img" />
              )}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

function LinkTick({ checked, disabled, label, name, value }: { checked: boolean; disabled: boolean; label: string; name: string; value: string }) {
  return (
    <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 border-t border-line pt-2 text-sm font-medium text-ink">
      <input className="size-5 shrink-0 accent-brand-600" defaultChecked={checked} disabled={disabled} name={name} type="checkbox" value={value} />
      {label}
    </label>
  );
}

/**
 * For a member who is waiting (the review queue, or their edit view): what they typed beside what the club already has for the same
 * employee code, and one button that approves and links whatever is ticked. Sources that are the
 * same person (code and name) come ticked; anything else staff tick themselves.
 */
export function MemberReviewCard({
  disabled,
  list,
  member,
  next,
  nextInstructorCode,
  nextMemberCode,
  review,
  types,
}: {
  disabled: boolean;
  /** query string of the list on screen: approving comes back to it */
  list: string;
  member: {
    coach_request_status?: string | null;
    department: string | null;
    employee_code: string | null;
    full_name: string;
    id: string;
    member_code: string | null;
    member_type_id?: string | null;
    organization: string | null;
    phone: string | null;
    user_id?: string | null;
  };
  /** the applicant the queue opens after this one is approved; none = the first still waiting */
  next?: string | null;
  /** the number an instructor would get, e.g. PEAGC-TP/GI-02 */
  nextInstructorCode: string | null;
  nextMemberCode: string | null;
  review: MemberReview;
  types: MemberType[];
}) {
  const { applicants, directory, issues, verdict } = review;
  const asksToTeach = member.coach_request_status === "requested";
  // Back for a second check: an instructor keeps the instructor number, which is not typed here.
  const teaches = Boolean(types.find((type) => type.id === member.member_type_id)?.is_instructor);
  const ordinaryCode = member.member_code && /^PEAGC-\d+$/.test(member.member_code) ? member.member_code : null;
  const unit = directory ? [directory.row.department, directory.row.bureau, directory.row.work_line].find(Boolean) : null;
  const approveLabel = (
    <>
      <SaveIcon aria-hidden="true" className="size-4" />
      ยืนยันและอนุมัติ
    </>
  );

  return (
    <form action={approveMember} className="mt-3 grid gap-3 rounded-xl border border-line bg-canvas p-3 sm:p-4" data-member={member.id} data-review={verdict}>
      <input name="memberId" type="hidden" value={member.id} />
      <input name="reviewed" type="hidden" value="1" />
      <input name="list" type="hidden" value={list} />
      {next ? <input name="next" type="hidden" value={next} /> : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge tone={verdictTones[verdict]}>{reviewVerdictLabels[verdict]}</StatusBadge>
        {asksToTeach ? <StatusBadge tone="info">สมัครเป็นผู้สอน</StatusBadge> : null}
        {issues.length ? <p className="min-w-0 text-sm text-warning">{issues.join(" · ")}</p> : null}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Source
          facts={[
            { label: "ชื่อ", value: member.full_name },
            { label: "รหัสพนักงาน", value: member.employee_code },
            { label: "เบอร์โทร", value: formatPhone(member.phone) },
            { label: "หน่วยงาน", value: member.department || member.organization },
          ]}
          title="ข้อมูลที่กรอกตอนสมัคร"
        />
        {directory ? (
          <Source
            facts={[
              { label: "ชื่อ", ok: directory.sameName, value: directory.row.full_name },
              { label: "รหัสพนักงาน", ok: true, value: member.employee_code },
              { label: "เลข สฟภ.", value: directory.row.association_member_code },
              { label: "หน่วยงาน", value: unit },
            ]}
            title={`ฐานสมาชิกสมาคม${directory.usable ? "" : " (พ้นสภาพ)"}`}
          >
            <LinkTick checked={directory.preselected} disabled={disabled} label="ใช้ชื่อและหน่วยงานจากฐานสมาคม" name="directoryId" value={directory.row.id} />
          </Source>
        ) : null}
        {applicants.map(({ applicant, bookingId, checks, linkedElsewhere, preselected }) => (
          <Source
            facts={[
              { label: "ชื่อ", ok: Boolean(checks.name), value: [applicant.first_name, applicant.last_name].filter(Boolean).join(" ") },
              { label: "รหัสพนักงาน", ok: Boolean(checks.employee_code), value: applicant.emp_id?.trim() },
              { label: "เบอร์โทร", ok: Boolean(checks.phone), value: formatPhone(applicant.phone ?? null) },
              { label: "เลข สฟภ.", value: applicant.association_no },
              {
                label: "โครงการ",
                value: [applicant.cohort_title, applicant.group_starts_at ? `เริ่ม ${formatThaiDateShort(applicant.group_starts_at)}` : null, applicant.booking_ref]
                  .filter(Boolean)
                  .join(" · "),
              },
            ]}
            key={bookingId}
            title="ใบสมัครเรียน"
          >
            {linkedElsewhere ? (
              <p className="mt-3 border-t border-line pt-3 text-sm text-warning">เชื่อมกับสมาชิกคนอื่นแล้ว</p>
            ) : (
              <LinkTick
                checked={preselected}
                disabled={disabled}
                label={`คนเดียวกัน เชื่อมสิทธิ์เรียน ${applicant.session_count ?? 0} คาบ`}
                name="bookingIds"
                value={bookingId}
              />
            )}
          </Source>
        ))}
      </div>

      <MemberReviewType
        asInstructor={asksToTeach || teaches}
        disabled={disabled}
        generalCode={ordinaryCode ?? nextMemberCode}
        hasLogin={Boolean(member.user_id)}
        instructorCode={teaches ? member.member_code : nextInstructorCode}
        types={types}
      />

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
        <MoreSettings hint="ไม่บังคับ" title="กำหนดเลขเองและหมายเหตุ">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={fieldLabel}>เลขสมาชิก</span>
              <input
                autoComplete="off"
                className={`${fieldInputClass("sm")} uppercase`}
                defaultValue={ordinaryCode ?? ""}
                data-invalid-message="พิมพ์เลขสมาชิก เช่น 100 หรือ PEAGC-0100 หรือเว้นว่างเพื่อใช้เลขถัดไป"
                disabled={disabled}
                list={RESERVED_CODES_LIST_ID}
                name="memberCode"
                pattern={MEMBER_CODE_INPUT_PATTERN}
                placeholder={nextMemberCode ? `เว้นว่าง = ${nextMemberCode}` : "เว้นว่าง = เลขถัดไป"}
              />
            </label>
            <label className="block">
              <span className={fieldLabel}>หมายเหตุการตรวจสอบ</span>
              <input className={fieldInputClass("sm")} disabled={disabled} maxLength={300} name="verificationNote" placeholder="เช่น โทรยืนยันแล้ว" />
            </label>
          </div>
        </MoreSettings>
        {verdict === "ready" ? (
          <SubmitButton className={`${buttonClass("primary")} w-full max-md:h-11 md:w-auto`} disabled={disabled} pendingText="กำลังอนุมัติ...">
            {approveLabel}
          </SubmitButton>
        ) : (
          <ConfirmSubmitButton
            className={`${buttonClass("primary")} w-full max-md:h-11 md:w-auto`}
            confirmLabel="ตรวจแล้ว อนุมัติ"
            disabled={disabled}
            message={`${issues.length ? issues.join(" · ") : reviewVerdictLabels[verdict]} อนุมัติแล้วเข้าใช้งานได้ทันที`}
            title={`อนุมัติ ${member.full_name}?`}
            tone="primary"
          >
            {approveLabel}
          </ConfirmSubmitButton>
        )}
      </div>
      {applicants.length || directory ? (
        <p className="flex items-start gap-1.5 text-xs text-ink-subtle">
          <Link2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          ระบบเทียบด้วยรหัสพนักงาน และติ๊กให้เฉพาะข้อมูลที่ทั้งรหัสและชื่อตรงกัน
        </p>
      ) : null}
    </form>
  );
}
