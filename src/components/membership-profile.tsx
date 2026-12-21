import { ChevronDown, Download, FileLock2, ShieldCheck, Trash2 } from "lucide-react";

import { requestDataDeletion } from "@/app/member/membership/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { MembershipApplicantFields } from "@/components/membership-applicant-fields";
import { PRIVACY_POLICY_DATE, PrivacyNoticeSections } from "@/components/privacy-notice";
import { PrivacyNoticeDialog } from "@/components/privacy-notice-dialog";
import { buttonClass, fieldHint, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { formatThaiDate, formatThaiDateTime } from "@/lib/display";
import { loadMyMembership } from "@/lib/membership/member-data";

function Required() {
  return (
    <span aria-hidden="true" className="text-danger">
      {" "}*
    </span>
  );
}

/**
 * Identity block of the sign-up form: general member ("พนักงาน กฟภ." with an employee code checked
 * against the association directory, or "บุคคลภายนอก" with a sponsor's number) or instructor.
 */
export async function MembershipIdentityFields({
  defaultEmployeeCode,
  disabled,
  inputClassName,
  teaching,
  userId,
}: {
  defaultEmployeeCode?: string | null;
  disabled?: boolean;
  inputClassName: string;
  /** members.coach_request_status: "requested" (waiting for staff) or "approved" (is an instructor) */
  teaching: string | null;
  userId: string | null;
}) {
  const mine = await loadMyMembership(userId);
  const external = mine.member?.applicant_type === "external";
  return (
    <MembershipApplicantFields
      defaultEmployeeCode={defaultEmployeeCode}
      defaultKind={teaching === "approved" || teaching === "requested" ? "instructor" : "general"}
      defaultSponsorCode={mine.sponsor?.member_code ?? null}
      defaultType={external ? "external" : "staff"}
      disabled={disabled}
      inputClassName={inputClassName}
      kindLocked={teaching === "approved"}
    />
  );
}

/**
 * PDPA consent inside the sign-up / profile form: required once (stored with the policy version),
 * plus the optional consent to publish event photos, which members can change any time. Rendered
 * as one section of the form card; the privacy notice opens in a dialog so typed values stay.
 */
export async function MembershipConsentFields({ disabled, userId }: { disabled?: boolean; userId: string | null }) {
  const mine = await loadMyMembership(userId);
  if (!mine.available && !disabled) return null;
  const consentedAt = mine.member?.pdpa_consent_at ?? null;

  return (
    <section aria-labelledby="consent-title" className="grid gap-3 p-4 sm:p-6" id="consent">
      <div>
        <h2 className="text-base font-semibold text-ink" id="consent-title">
          การให้ความยินยอม
        </h2>
        {/* A div, not a p: the dialog inside holds headings and lists, which a p may not contain. */}
        <div className="mt-0.5 text-sm text-ink-muted">
          โปรดอ่าน{" "}
          <PrivacyNoticeDialog policyDate={formatThaiDate(PRIVACY_POLICY_DATE)} triggerLabel="ประกาศความเป็นส่วนตัว">
            <PrivacyNoticeSections headingClassName="text-base" />
          </PrivacyNoticeDialog>{" "}
          ก่อนให้ความยินยอม
        </div>
      </div>

      {consentedAt ? (
        <p className="flex items-start gap-2 rounded-lg bg-success-bg px-3 py-2.5 text-sm font-medium text-success">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ให้ความยินยอมในการเก็บรวบรวมและใช้ข้อมูลส่วนบุคคลแล้ว เมื่อ {formatThaiDateTime(consentedAt)}
        </p>
      ) : (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
          <input
            className="mt-0.5 size-5 shrink-0 accent-brand-600"
            data-required-message="กรุณาให้ความยินยอมก่อนส่งใบสมัคร"
            disabled={disabled}
            name="pdpaConsent"
            required
            type="checkbox"
            value="yes"
          />
          <span className="text-sm text-ink">
            ข้าพเจ้ายินยอมให้ชมรมเก็บรวบรวมและใช้ข้อมูลส่วนบุคคล ได้แก่ ชื่อ-นามสกุล หมายเลขโทรศัพท์ รหัสพนักงาน
            และประวัติการใช้บริการ เพื่อการบริหารจัดการสมาชิก ชั้นเรียน และกิจกรรมของชมรม
            <Required />
          </span>
        </label>
      )}

      <input name="photoConsentShown" type="hidden" value="1" />
      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
        <input
          className="mt-0.5 size-5 shrink-0 accent-brand-600"
          defaultChecked={Boolean(mine.member?.photo_consent)}
          disabled={disabled}
          name="photoConsent"
          type="checkbox"
          value="yes"
        />
        <span className="text-sm text-ink">
          ข้าพเจ้ายินยอมให้ชมรมเผยแพร่ภาพถ่ายกิจกรรมที่มีข้าพเจ้าปรากฏอยู่ผ่านช่องทางประชาสัมพันธ์ของชมรม{" "}
          <span className="whitespace-nowrap text-ink-muted">(ไม่บังคับ)</span>
        </span>
      </label>
    </section>
  );
}

/**
 * Outside the profile form, folded into one row at the bottom of the page: download my data, or
 * file a deletion request that staff review and approve (or decline) on the admin members page.
 * Opens itself when the URL ends in #privacy (PlatformOpenHash on the profile page).
 */
export async function MembershipPrivacyPanel({ isBypass, userId }: { isBypass: boolean; userId: string | null }) {
  const mine = await loadMyMembership(userId);
  if (!isBypass && (!mine.available || !mine.member)) return null;

  return (
    <details className="group mt-4 scroll-mt-4 rounded-xl border border-line bg-white shadow-card" id="privacy">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:px-6 [&::-webkit-details-marker]:hidden">
        <FileLock2 className="size-5 shrink-0 text-brand-600" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-ink">ข้อมูลส่วนตัวของฉัน</span>
          <span className="block text-sm text-ink-muted">ดาวน์โหลดสำเนาข้อมูล หรือยื่นคำขอลบข้อมูลตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล</span>
        </span>
        {mine.openDeleteRequestAt ? (
          <span className="shrink-0 rounded-full bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">รอเจ้าหน้าที่พิจารณา</span>
        ) : null}
        <ChevronDown className="size-5 shrink-0 text-ink-subtle transition group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className="grid gap-4 border-t border-line p-4 sm:p-6 md:grid-cols-2">
        <div className="rounded-lg border border-line p-4">
          <h3 className="font-semibold text-ink">ดาวน์โหลดข้อมูลของฉัน</h3>
          <p className="mt-1 text-sm text-ink-muted">ไฟล์ JSON ประกอบด้วยข้อมูลสมาชิก การจอง การชำระเงิน สกอร์ และแต้มสะสมของท่าน</p>
          {isBypass ? (
            <button className={`${buttonClass("secondary", "sm")} mt-3`} disabled type="button">
              <Download className="size-4" aria-hidden="true" />
              ดาวน์โหลดข้อมูล
            </button>
          ) : (
            <a className={`${buttonClass("secondary", "sm")} mt-3`} download href="/member/membership/export">
              <Download className="size-4" aria-hidden="true" />
              ดาวน์โหลดข้อมูล
            </a>
          )}
        </div>

        <div className="rounded-lg border border-danger/20 p-4">
          <h3 className="font-semibold text-ink">ยื่นคำขอลบข้อมูล</h3>
          {mine.openDeleteRequestAt ? (
            <p className="mt-1 text-sm text-warning">
              ยื่นคำขอแล้วเมื่อ {formatThaiDateTime(mine.openDeleteRequestAt)} อยู่ระหว่างรอเจ้าหน้าที่พิจารณา
            </p>
          ) : (
            <form action={requestDataDeletion} className="mt-1 grid gap-3">
              <p className="text-sm text-ink-muted">
                เจ้าหน้าที่จะพิจารณาคำขอ หากอนุมัติ ระบบจะปิดบัญชีสมาชิกและลบข้อมูลที่ไม่จำเป็นต้องเก็บตามกฎหมาย
                ส่วนข้อมูลทางการเงินจะเก็บไว้ตามระยะเวลาที่กฎหมายกำหนด
              </p>
              <label className="block">
                <span className={fieldLabel}>เหตุผล (ไม่บังคับ)</span>
                <textarea className={fieldTextarea} disabled={isBypass} maxLength={500} name="note" rows={2} />
                <span className={fieldHint}>ไม่เกิน 500 ตัวอักษร</span>
              </label>
              <ConfirmSubmitButton
                className={`${buttonClass("danger", "sm")} w-full sm:w-fit`}
                confirmLabel="ยื่นคำขอ"
                disabled={isBypass}
                message="คำขอนี้จะส่งให้เจ้าหน้าที่พิจารณาและอนุมัติ หากอนุมัติ บัญชีสมาชิกของท่านจะถูกปิด และจะไม่สามารถจองชั้นเรียนหรือสมัครกิจกรรมได้อีก"
                title="ยืนยันการยื่นคำขอลบข้อมูล"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                ยื่นคำขอลบข้อมูล
              </ConfirmSubmitButton>
            </form>
          )}
        </div>
      </div>
    </details>
  );
}
