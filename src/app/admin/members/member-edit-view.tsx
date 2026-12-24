import Link from "next/link";
import { ArrowLeft, Eye, KeyRound } from "lucide-react";

import {
  archiveMember,
  changeMemberLifecycle,
  restoreMember,
  setMembershipExpiry,
} from "@/app/admin/members/actions";
import { setCoachRate } from "@/app/admin/members/coach-actions";
import {
  type Instructor,
  type MemberRow,
  effectiveMatchStatus,
  employeeMatchLabels,
  matchTone,
  memberKindLabel,
  mismatchLabel,
  statusReasonLabels,
} from "@/app/admin/members/member-rows";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SubmitButton } from "@/components/submit-button";
import { RESERVED_CODES_LIST_ID } from "@/components/member-code-reservations";
import { MemberAvatar } from "@/components/member-avatar";
import { MemberTypeFields } from "@/components/member-type-fields";
import { DateField } from "@/components/ui/date-fields";
import { MoreSettings } from "@/components/ui/more-settings";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldHint, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiDate, formatThaiDateShort, formatThaiDateTime, orUnset } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { employeeMatchCheckLabels, employeeMatchReasonLabels, labelFor, memberStatusLabels } from "@/lib/labels";
import type { CoachCodeBook } from "@/lib/lessons/coach-code";
import { type MemberLifecycle, memberLifecycleLabels, storedMemberStatuses } from "@/lib/membership/lifecycle";
import { REJECTED_KEEP_DAYS, rejectedEraseDate } from "@/lib/membership/applicant-erase";
import { MEMBER_CODE_INPUT_PATTERN } from "@/lib/membership/member-code";
import { matchReasonLabels, matchReasonOf } from "@/lib/membership/matching";
import type { MemberType } from "@/lib/membership/member-type";
import { EMAIL_ERROR, HANDICAP_MAX, HANDICAP_MIN, PHONE_ERROR, PHONE_HINT, PHONE_PATTERN } from "@/lib/validation";

const AddIcon = appIcons.add;
const AuditIcon = appIcons.audit;
const DeleteIcon = appIcons.delete;
const SaveIcon = appIcons.save;

/** Buttons and links of this view: 44 px tall on phones, the usual size from md up. */
const tapTall = "max-md:h-11";

function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-danger">
      {" "}*
    </span>
  );
}

/** One headed part of the member form; the parts are separated by a line. */
function FormSection({ children, hint, title }: { children: React.ReactNode; hint?: string; title: string }) {
  return (
    <section className="grid gap-4 border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0">
      <div>
        <h3 className="text-h3 font-semibold text-ink">{title}</h3>
        {hint ? <p className="text-sm text-ink-subtle">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * "ค่าสอน" of a member who teaches: baht per teaching hour, used by the monthly pay summary
 * (/admin/reports/pay) and shown to the instructor on /coach. Also the way to their away days.
 */
function InstructorPay({ coachId, disabled, list, memberId, rate }: { coachId: string; disabled: boolean; list: string; memberId: string; rate: number | null }) {
  return (
    <section aria-labelledby="instructor-pay-title" className="grid gap-3 rounded-xl border border-line bg-white p-4 shadow-card">
      <div>
        <h2 className="text-h3 font-semibold text-ink" id="instructor-pay-title">
          ค่าสอน
        </h2>
        <p className="text-sm text-ink-subtle">ใช้คิดสรุปค่าสอนรายเดือน ผู้สอนเห็นยอดของตัวเองในหน้าตารางสอน</p>
      </div>
      <form action={setCoachRate} className="grid gap-3">
        <input name="coachId" type="hidden" value={coachId} />
        <input name="memberId" type="hidden" value={memberId} />
        <input name="list" type="hidden" value={list} />
        <label className="block">
          <span className={fieldLabel}>ค่าสอนต่อชั่วโมง (บาท)</span>
          <input
            className={`${fieldInputClass("md")} tabular-nums`}
            defaultValue={rate ?? ""}
            disabled={disabled}
            inputMode="decimal"
            name="rate"
            pattern="[0-9,]+([.][0-9]{1,2})?"
            placeholder="เช่น 500"
          />
          <span className={fieldHint}>เว้นว่างถ้ายังไม่ได้ตกลงค่าสอน</span>
        </label>
        <SubmitButton className={`${buttonClass("secondary", "sm")} ${tapTall} w-full sm:w-fit`} disabled={disabled} pendingText="กำลังบันทึก...">
          บันทึกค่าสอน
        </SubmitButton>
      </form>
      <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 underline-offset-4 hover:underline" href={`/coach?coach=${coachId}#away`}>
        ดูตารางสอนและวันที่ไม่ว่าง
      </Link>
    </section>
  );
}

/**
 * Add and edit form of a member, in three parts (ข้อมูลส่วนตัว / ประเภทและเลขสมาชิก /
 * สถานะสมาชิก) with the less used fields folded under "ข้อมูลเพิ่มเติม", and one save button.
 */
export function MemberForm({
  action,
  cancelHref,
  codeBook,
  defaultTypeId,
  disabled,
  instructor,
  lifecycle,
  list,
  load,
  member,
  memberTypes,
  nextMemberCode,
  otherInstructors = [],
}: {
  action: (formData: FormData) => void;
  /** the list to go back to; shown as "ยกเลิก" beside the save button */
  cancelHref?: string;
  codeBook?: CoachCodeBook | null;
  defaultTypeId: string;
  disabled?: boolean;
  instructor?: Instructor;
  /** where the membership stands now (status, end date), shown above the status field */
  lifecycle?: React.ReactNode;
  /** query string of the list the form was opened from: the answer keeps it */
  list?: string;
  /** classes the instructor still has ahead, in words */
  load?: string | null;
  member?: MemberRow;
  memberTypes: MemberType[];
  nextMemberCode: string | null;
  otherInstructors?: { id: string; name: string }[];
}) {
  // The number of a member who teaches is their instructor code, set with the type.
  const teaches = Boolean(instructor && codeBook && instructor.saved.typeId);
  return (
    <form action={action} className="grid gap-5">
      {member ? <input name="memberId" type="hidden" value={member.id} /> : null}
      {list !== undefined ? <input name="list" type="hidden" value={list} /> : null}

      <FormSection title="ข้อมูลส่วนตัว">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className={fieldLabel}>
              ชื่อ-นามสกุล
              <RequiredMark />
            </span>
            <input
              className={fieldInput}
              data-required-message="กรุณากรอกชื่อ-นามสกุลของสมาชิก"
              defaultValue={member?.full_name ?? ""}
              disabled={disabled}
              maxLength={150}
              name="fullName"
              required
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>เบอร์โทร</span>
            <input
              autoComplete="off"
              className={`${fieldInput} tabular-nums`}
              data-invalid-message={PHONE_ERROR}
              defaultValue={member?.phone?.replace(/\D/g, "") ?? ""}
              disabled={disabled}
              inputMode="numeric"
              maxLength={10}
              name="phone"
              pattern={PHONE_PATTERN}
              placeholder="0812345678"
            />
            <span className={fieldHint}>{PHONE_HINT}</span>
          </label>
          <label className="block">
            <span className={fieldLabel}>อีเมล</span>
            <input
              className={fieldInput}
              data-invalid-message={EMAIL_ERROR}
              defaultValue={member?.email ?? ""}
              disabled={disabled}
              name="email"
              placeholder="name@example.com"
              type="email"
            />
          </label>
        </div>
      </FormSection>

      <FormSection title="ประเภทและเลขสมาชิก">
        <MemberTypeFields
          blocked={
            !member ? "ตั้งเป็นผู้สอนได้หลังสมาชิกมีบัญชีเข้าสู่ระบบ" : !member.user_id ? "สมาชิกนี้ยังไม่มีบัญชีเข้าสู่ระบบ จึงตั้งเป็นผู้สอนไม่ได้" : null
          }
          codeBook={codeBook}
          currentId={member?.member_type_id ?? defaultTypeId}
          disabled={Boolean(disabled)}
          instructor={instructor}
          load={load ?? null}
          memberCode={member?.member_code ?? null}
          others={otherInstructors}
          types={memberTypes}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {teaches ? null : (
            <label className="block">
              <span className={fieldLabel}>เลขสมาชิก</span>
              <input
                autoComplete="off"
                className={`${fieldInput} uppercase`}
                defaultValue={member?.member_code ?? ""}
                disabled={disabled}
                data-invalid-message="พิมพ์เลขสมาชิก เช่น 100 หรือ PEAGC-0100 หรือเว้นว่างเพื่อใช้เลขถัดไป"
                list={RESERVED_CODES_LIST_ID}
                name="memberCode"
                pattern={MEMBER_CODE_INPUT_PATTERN}
                placeholder={nextMemberCode ? `เว้นว่าง = ${nextMemberCode}` : "เว้นว่าง = เลขถัดไป"}
              />
              <span className={fieldHint}>
                {member?.member_code
                  ? "เว้นว่างเพื่อใช้เลขเดิม"
                  : `เว้นว่างเพื่อใช้เลขถัดไป${nextMemberCode ? ` (${nextMemberCode})` : ""}`}
              </span>
            </label>
          )}
          <label className="block">
            <span className={fieldLabel}>รหัสพนักงาน</span>
            <input
              autoComplete="off"
              className={`${fieldInput} uppercase`}
              defaultValue={member?.employee_code ?? ""}
              disabled={disabled}
              maxLength={30}
              name="employeeCode"
            />
            <span className={fieldHint}>พนักงาน PEA เท่านั้น ห้ามซ้ำกับสมาชิกคนอื่น</span>
          </label>
        </div>
      </FormSection>

      <FormSection title="สถานะสมาชิก">
        {lifecycle}
        <label className="block sm:max-w-xs">
          <span className={fieldLabel}>สถานะ</span>
          <select className={fieldInput} defaultValue={member?.status ?? "active"} disabled={disabled} name="status">
            {storedMemberStatuses.map((value) => (
              <option key={value} value={value}>
                {memberStatusLabels[value] ?? value}
              </option>
            ))}
          </select>
          {member ? <span className={fieldHint}>ระงับ คืนสิทธิ์ หรือพ้นสภาพพร้อมเหตุผล ใช้กล่อง &quot;ระงับ คืนสิทธิ์ และวันหมดอายุ&quot;</span> : null}
        </label>
      </FormSection>

      <MoreSettings hint="ชื่อเล่น ไลน์ หน่วยงาน วันที่เข้าร่วม แต้มต่อ หมายเหตุ" title="ข้อมูลเพิ่มเติม">
        <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
          <label className="block">
            <span className={fieldLabel}>ชื่อเล่น</span>
            <input className={fieldInput} defaultValue={member?.nickname ?? ""} disabled={disabled} name="nickname" />
          </label>
          <label className="block">
            <span className={fieldLabel}>ไอดีไลน์</span>
            <input className={fieldInput} defaultValue={member?.line_id ?? ""} disabled={disabled} name="lineId" />
          </label>
          <DateField defaultValue={member?.joined_at} disabled={disabled} label="วันที่เข้าร่วม" name="joinedAt" />
        </div>
        {/* Three similar-sounding fields: say which one is for whom. */}
        <fieldset className="grid gap-4 rounded-lg border border-line bg-white p-4 @2xl:grid-cols-3">
          <legend className="px-1 text-sm font-semibold text-ink">หน่วยงาน</legend>
          <label className="block">
            <span className={fieldLabel}>หน่วยงาน (กอง)</span>
            <input className={fieldInput} defaultValue={member?.department ?? ""} disabled={disabled} name="department" />
            <span className={fieldHint}>พนักงาน PEA: ตามฐานสมาชิกสมาคม เช่น กองบริการ</span>
          </label>
          <label className="block">
            <span className={fieldLabel}>สังกัด (สายงาน / สำนัก)</span>
            <input className={fieldInput} defaultValue={member?.affiliation ?? ""} disabled={disabled} name="affiliation" />
            <span className={fieldHint}>พนักงาน PEA: ตามฐานสมาชิกสมาคม</span>
          </label>
          <label className="block">
            <span className={fieldLabel}>หน่วยงาน / บริษัท</span>
            <input className={fieldInput} defaultValue={member?.organization ?? ""} disabled={disabled} name="organization" />
            <span className={fieldHint}>บุคคลภายนอก: ชื่อบริษัทหรือหน่วยงานที่สังกัด</span>
          </label>
        </fieldset>
        <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
          <label className="block">
            <span className={fieldLabel}>แต้มต่อ</span>
            <input
              className={`${fieldInput} tabular-nums`}
              defaultValue={member?.handicap ?? ""}
              disabled={disabled}
              inputMode="decimal"
              max={HANDICAP_MAX}
              min={HANDICAP_MIN}
              name="handicap"
              step="0.1"
              type="number"
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>ระดับฝีมือ</span>
            <select className={fieldInput} defaultValue={member?.skill_level ?? ""} disabled={disabled} name="skillLevel">
              <option value="">ยังไม่ระบุ</option>
              <option value="beginner">เริ่มต้น</option>
              <option value="intermediate">ปานกลาง</option>
              <option value="advanced">ชำนาญ</option>
            </select>
          </label>
          <label className="block">
            <span className={fieldLabel}>หมายเหตุ</span>
            <input className={fieldInput} defaultValue={member?.note ?? ""} disabled={disabled} name="note" />
          </label>
        </div>
      </MoreSettings>

      {/* One save button. Editing a member it stays in reach above the phone tab bar. */}
      <div
        className={
          member
            ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center gap-2 border-t border-line bg-white/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5 lg:bottom-0 lg:rounded-b-xl"
            : "flex flex-wrap items-center gap-2"
        }
      >
        <button className={`${buttonClass("primary")} ${tapTall} ${member ? "flex-1 sm:flex-none" : "w-full sm:w-fit"}`} disabled={disabled} type="submit">
          {member ? <SaveIcon className="size-4" aria-hidden="true" /> : <AddIcon className="size-4" aria-hidden="true" />}
          {member ? "บันทึกการแก้ไข" : "เพิ่มสมาชิก"}
        </button>
        {cancelHref ? (
          <Link className={`${buttonClass("ghost")} ${tapTall}`} href={cancelHref}>
            ยกเลิก
          </Link>
        ) : null}
      </div>
    </form>
  );
}

/** Where the membership stands: status, end date and the reason, above the status field. */
function LifecycleSummary({ lifecycle, member }: { lifecycle: MemberLifecycle; member: MemberRow }) {
  const reasonText = member.status_reason ? (statusReasonLabels[member.status_reason] ?? member.status_reason) : null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-canvas px-3 py-2 text-sm text-ink-muted">
      <StatusBadge kind="memberLifecycle" status={lifecycle}>
        {memberLifecycleLabels[lifecycle]}
      </StatusBadge>
      <span>ใช้ได้ถึง {member.membership_expires_at ? formatThaiDate(member.membership_expires_at) : "ไม่มีวันหมดอายุ"}</span>
      {reasonText ? <span>· เหตุผล: {reasonText}</span> : null}
    </p>
  );
}

/** ระงับ / คืนสิทธิ์ / พ้นสภาพ and the end date, each with a reason (their own forms and buttons). */
function LifecyclePanel({
  disabled,
  lifecycle,
  list,
  member,
  schemaReady,
}: {
  disabled: boolean;
  lifecycle: MemberLifecycle;
  list: string;
  member: MemberRow;
  schemaReady: boolean;
}) {
  const changes: Array<{ label: string; value: string }> = [];
  if (lifecycle === "active" || lifecycle === "expiring" || lifecycle === "expired") {
    changes.push({ label: "ระงับสิทธิ์", value: "suspend" }, { label: "พ้นสภาพ/ลาออก", value: "resign" });
  } else if (lifecycle === "suspended") {
    changes.push({ label: "คืนสิทธิ์", value: "resume" }, { label: "พ้นสภาพ/ลาออก", value: "resign" });
  } else if (lifecycle === "resigned") {
    changes.push({ label: "กลับมาเป็นสมาชิก", value: "resume" });
  }

  return (
    <section aria-labelledby="member-lifecycle-title" className="rounded-xl border border-line bg-white p-4 text-sm shadow-card">
      <h2 className="text-h3 font-semibold text-ink" id="member-lifecycle-title">
        ระงับ คืนสิทธิ์ และวันหมดอายุ
      </h2>
      <p className="mt-0.5 text-ink-subtle">บันทึกทีละเรื่องพร้อมเหตุผล เก็บในประวัติการแก้ไข</p>
      {!schemaReady ? (
        <p className="mt-3 text-warning">ระงับสิทธิ์ คืนสิทธิ์ และวันหมดอายุ ใช้ได้หลังอัปเดตฐานข้อมูล</p>
      ) : (
        <div className="mt-3 grid gap-3">
          {changes.length ? (
            <form action={changeMemberLifecycle} className="grid gap-3 rounded-lg bg-canvas p-3">
              <input name="memberId" type="hidden" value={member.id} />
              <input name="list" type="hidden" value={list} />
              <label className="block">
                <span className={fieldLabel}>เปลี่ยนเป็น</span>
                <select className={fieldInputClass("sm")} disabled={disabled} name="change">
                  {changes.map((change) => (
                    <option key={change.value} value={change.value}>
                      {change.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={fieldLabel}>
                  เหตุผล
                  <RequiredMark />
                </span>
                <input
                  className={fieldInputClass("sm")}
                  data-required-message="กรุณาใส่เหตุผล"
                  disabled={disabled}
                  maxLength={300}
                  name="reason"
                  placeholder="เช่น ค้างค่าบำรุง หรือแจ้งลาออกทางโทรศัพท์"
                  required
                />
              </label>
              <button className={`${buttonClass("secondary", "sm")} ${tapTall} w-full sm:w-fit`} disabled={disabled} type="submit">
                <SaveIcon className="size-4" aria-hidden="true" />
                บันทึกสถานะ
              </button>
            </form>
          ) : null}
          <form action={setMembershipExpiry} className="grid gap-3 rounded-lg bg-canvas p-3">
            <input name="memberId" type="hidden" value={member.id} />
            <input name="list" type="hidden" value={list} />
            <DateField defaultValue={member.membership_expires_at} disabled={disabled} label="ใช้ได้ถึง" name="membershipExpiresAt" size="sm" />
            <label className="block">
              <span className={fieldLabel}>
                เหตุผล
                <RequiredMark />
              </span>
              <input
                className={fieldInputClass("sm")}
                data-required-message="กรุณาใส่เหตุผล"
                disabled={disabled}
                maxLength={300}
                name="reason"
                placeholder="เช่น ชำระเงินสดที่สนาม"
                required
              />
            </label>
            <button className={`${buttonClass("secondary", "sm")} ${tapTall} w-full sm:w-fit`} disabled={disabled} type="submit">
              <SaveIcon className="size-4" aria-hidden="true" />
              บันทึกวันหมดอายุ
            </button>
          </form>
        </div>
      )}
    </section>
  );
}

/** The member compared with the association directory, and who vouched for an outsider. */
function MatchResult({ member }: { member: MemberRow }) {
  const match = effectiveMatchStatus(member);
  const reason = matchReasonOf(member.employee_match_detail);
  return (
    <section aria-labelledby="member-match-title" className="rounded-xl border border-line bg-white p-4 text-sm shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-h3 font-semibold text-ink" id="member-match-title">
          ผลเทียบฐานสมาชิกสมาคม
        </h2>
        {reason ? (
          <StatusBadge tone={reason === "external" ? "info" : "warning"}>{matchReasonLabels[reason]}</StatusBadge>
        ) : (
          <StatusBadge tone={matchTone(match)}>{labelFor(employeeMatchLabels, match)}</StatusBadge>
        )}
      </div>
      {member.employee_match_detail?.checks ? (
        <dl className="mt-3 grid grid-cols-2 gap-2">
          {Object.entries(member.employee_match_detail.checks).map(([key, ok]) => (
            <div className="rounded-md bg-canvas px-3 py-2" key={key}>
              <dt className="text-xs font-medium text-ink-subtle">{labelFor(employeeMatchCheckLabels, key)}</dt>
              <dd className={`mt-0.5 font-semibold ${ok ? "text-success" : "text-danger"}`}>{ok ? "ผ่าน" : "ไม่ผ่าน"}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-ink-muted">
          {member.employee_match_detail?.reason
            ? labelFor(employeeMatchReasonLabels, member.employee_match_detail.reason)
            : "ยังไม่มีผลเทียบกับฐานสมาชิกสมาคม"}
        </p>
      )}
      {member.sponsor ? (
        <p className="mt-2 text-ink">
          สมาชิกผู้รับรอง: <span className="font-semibold">{member.sponsor.full_name}</span>
          {member.sponsor.member_code ? <span className="ml-1 tabular-nums text-ink-muted">{member.sponsor.member_code}</span> : null}
        </p>
      ) : member.employee_match_detail?.sponsor_code ? (
        <p className="mt-2 text-ink">
          เลขสมาชิกผู้รับรองที่กรอก: <span className="font-semibold tabular-nums">{member.employee_match_detail.sponsor_code}</span>
        </p>
      ) : null}
    </section>
  );
}

/**
 * One member's edit view (`/admin/members?member=<id>`): instead of the list, with a way back to
 * the same list. A waiting applicant's review card comes first. The wrapper keeps the old row id
 * (`#member-<id>`), so links from other pages still land here.
 */
export function MemberEditView({
  backHref,
  canResetPassword,
  codeBook,
  defaultTypeId,
  detailHref,
  disabled,
  instructor,
  isBypass,
  lifecycle,
  list,
  load,
  member,
  memberTypes,
  nextMemberCode,
  otherInstructors,
  rate,
  review,
  schemaReady,
  updateAction,
  viewHref,
}: {
  backHref: string;
  canResetPassword: boolean;
  codeBook: CoachCodeBook | null;
  defaultTypeId: string;
  detailHref: string;
  disabled: boolean;
  instructor?: Instructor;
  isBypass: boolean;
  lifecycle: MemberLifecycle;
  list: string;
  load: string | null;
  member: MemberRow;
  memberTypes: MemberType[];
  nextMemberCode: string | null;
  otherInstructors: { id: string; name: string }[];
  /** an instructor's hourly rate in baht (null: not set); undefined: not an instructor */
  rate?: number | null;
  /** the review card of a waiting applicant */
  review: React.ReactNode;
  schemaReady: boolean;
  updateAction: (formData: FormData) => void;
  viewHref: string | null;
}) {
  const match = effectiveMatchStatus(member);
  const mismatch = mismatchLabel(member, match);
  const facts = [
    member.created_at ? `สมัครเมื่อ ${formatThaiDateShort(member.created_at)}` : null,
    member.updated_at ? `แก้ไขล่าสุด ${formatThaiDateTime(member.updated_at)}` : null,
  ].filter(Boolean);

  return (
    <div className="scroll-mt-24" id={`member-${member.id}`}>
      <Link className="-ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand-600 hover:underline" href={backHref}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        รายชื่อสมาชิก
      </Link>

      <header className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <MemberAvatar avatarUrl={member.avatar_url} displayName={member.full_name} seed={member.member_code ?? member.id} size="small" />
          <div className="min-w-0">
            <h1 className="text-h2 font-semibold text-brand-600 sm:text-[1.625rem] sm:leading-[2.125rem]">
              {member.full_name}
              {member.nickname ? <span className="ml-2 text-base font-normal text-ink-subtle">({member.nickname})</span> : null}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
              <span>
                เลขสมาชิก <span className="tabular-nums text-ink">{orUnset(member.member_code, "ยังไม่ออกเลข")}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{memberKindLabel(member)}</span>
              <StatusBadge kind="memberLifecycle" status={lifecycle}>
                {memberLifecycleLabels[lifecycle]}
              </StatusBadge>
              {mismatch ? <StatusBadge tone={matchReasonOf(member.employee_match_detail) === "external" ? "info" : "warning"}>{mismatch}</StatusBadge> : null}
            </p>
            {facts.length ? <p className="mt-0.5 text-xs text-ink-subtle">{facts.join(" · ")}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={`${buttonClass("secondary", "sm")} ${tapTall}`} href={detailHref}>
            <AuditIcon className="size-4" aria-hidden="true" />
            ดูประวัติ
          </Link>
          {viewHref ? (
            <Link aria-label={`ดูแบบสมาชิก ${member.full_name}`} className={`${buttonClass("ghost", "sm")} ${tapTall}`} href={viewHref} prefetch={false}>
              <Eye className="size-4" aria-hidden="true" />
              ดูแบบสมาชิก
            </Link>
          ) : null}
          {canResetPassword && member.user_id && !member.archived_at ? (
            <Link aria-label={`รีเซ็ตรหัสผ่านของ ${member.full_name}`} className={`${buttonClass("ghost", "sm")} ${tapTall}`} href={`${detailHref}#member-password`}>
              <KeyRound className="size-4" aria-hidden="true" />
              รีเซ็ตรหัส
            </Link>
          ) : null}
        </div>
      </header>

      {review ? (
        <section aria-labelledby="member-approve-title" className="mt-5 rounded-xl border border-warning/25 bg-white p-4 shadow-card sm:p-5">
          <h2 className="text-h3 font-semibold text-ink" id="member-approve-title">
            ตรวจและอนุมัติ
          </h2>
          <p className="text-sm text-ink-subtle">เทียบข้อมูลที่กรอกกับข้อมูลที่ชมรมมีอยู่ แล้วกดอนุมัติ หรือแก้ข้อมูลด้านล่างก่อน</p>
          {review}
        </section>
      ) : null}

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="member-edit-title" className="rounded-xl border border-line bg-white px-4 pt-4 shadow-card sm:px-5 sm:pt-5">
          <h2 className="sr-only" id="member-edit-title">
            แก้ไขข้อมูล {member.full_name}
          </h2>
          <MemberForm
            action={updateAction}
            cancelHref={backHref}
            codeBook={codeBook}
            defaultTypeId={defaultTypeId}
            disabled={disabled}
            instructor={instructor}
            key={`${member.id}:${member.updated_at ?? ""}`}
            lifecycle={<LifecycleSummary lifecycle={lifecycle} member={member} />}
            list={list}
            load={load}
            member={member}
            memberTypes={memberTypes}
            nextMemberCode={nextMemberCode}
            otherInstructors={otherInstructors}
          />
        </section>

        <div className="grid gap-4">
          <MatchResult member={member} />
          {instructor && rate !== undefined && !member.archived_at ? (
            <InstructorPay coachId={instructor.coachId} disabled={disabled} list={list} memberId={member.id} rate={rate} />
          ) : null}
          {member.archived_at ? null : (
            <LifecyclePanel disabled={disabled} lifecycle={lifecycle} list={list} member={member} schemaReady={schemaReady} />
          )}
          {isBypass ? null : member.archived_at ? (
            <form action={restoreMember} className="grid gap-3 rounded-xl border border-line bg-white p-4 shadow-card">
              <input name="memberId" type="hidden" value={member.id} />
              <input name="list" type="hidden" value={list} />
              {member.personal_data_erased_at ? (
                <p className="text-sm text-ink-muted" data-erased>
                  ไม่อนุมัติใบสมัคร และลบข้อมูลส่วนตัวแล้วเมื่อ {formatThaiDateShort(member.personal_data_erased_at)} ({REJECTED_KEEP_DAYS} วันหลังไม่อนุมัติ ตาม PDPA) นำกลับมาไม่ได้ ผู้สมัครสมัครใหม่ได้
                </p>
              ) : member.status_reason === "application_rejected" ? (
                <>
                  <p className="text-sm text-ink-muted">
                    ไม่อนุมัติใบสมัครแล้ว{member.applicant_message ? <> · เหตุผลที่ผู้สมัครเห็น: <span className="text-ink">{member.applicant_message}</span></> : null}
                  </p>
                  {member.archived_at ? (
                    <p className="text-sm text-ink-muted" data-erase-due>
                      ข้อมูลส่วนตัวจะถูกลบอัตโนมัติวันที่ {formatThaiDateShort(rejectedEraseDate(member.archived_at))} ({REJECTED_KEEP_DAYS} วันหลังไม่อนุมัติ ตาม PDPA)
                    </p>
                  ) : null}
                  <button className={`${buttonClass("secondary", "sm")} ${tapTall} w-full sm:w-fit`} type="submit">
                    นำกลับมารอตรวจ
                  </button>
                </>
              ) : (
                <>
                  <p className="text-sm text-ink-muted">สมาชิกนี้ถูกลบ (เก็บถาวร) แล้ว</p>
                  <button className={`${buttonClass("secondary", "sm")} ${tapTall} w-full sm:w-fit`} type="submit">
                    กู้คืนสมาชิก
                  </button>
                </>
              )}
            </form>
          ) : (
            <form action={archiveMember} className="grid gap-3 rounded-xl border border-danger/20 bg-white p-4 shadow-card">
              <input name="memberId" type="hidden" value={member.id} />
              <input name="list" type="hidden" value={list} />
              <p className="text-sm text-ink-muted">ลบออกจากรายการ (เก็บถาวร) ประวัติและเลขสมาชิกยังอยู่ กู้คืนได้</p>
              <ConfirmSubmitButton
                className={`${buttonClass("danger", "sm")} ${tapTall} w-full sm:w-fit`}
                confirmLabel="ลบสมาชิก"
                message={`ลบ ${member.full_name} ออกจากรายการ? (เก็บถาวร กู้คืนได้ภายหลัง)`}
                title="ยืนยันลบสมาชิก"
              >
                <DeleteIcon className="size-4" aria-hidden="true" />
                ลบสมาชิก
              </ConfirmSubmitButton>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
