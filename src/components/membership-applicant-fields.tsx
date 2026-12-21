"use client";

import { useState } from "react";

import { EmployeeCodeChecker } from "@/components/employee-code-checker";
import { fieldHint, fieldLabel } from "@/components/ui/styles";

export type MemberKind = "general" | "instructor";
type ApplicantType = "staff" | "external";
type Option<T extends string> = { hint: string; label: string; value: T };

const kinds: Option<MemberKind>[] = [
  { hint: "เรียนและร่วมกิจกรรม", label: "สมาชิกทั่วไป", value: "general" },
  { hint: "สอนกอล์ฟให้ชมรม", label: "ผู้สอน", value: "instructor" },
];
const applicants: Option<ApplicantType>[] = [
  { hint: "ใช้รหัสพนักงาน", label: "พนักงาน กฟภ.", value: "staff" },
  { hint: "มีสมาชิกรับรอง", label: "บุคคลภายนอก", value: "external" },
];

function Required() {
  return (
    <span aria-hidden="true" className="text-danger">
      {" "}*
    </span>
  );
}

function Choice<T extends string>({ disabled, legend, name, onPick, options, value }: { disabled?: boolean; legend: string; name: string; onPick: (value: T) => void; options: Option<T>[]; value: T }) {
  return (
    <fieldset>
      <legend className={fieldLabel}>
        {legend}<Required />
      </legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        {options.map((option) => {
          const checked = value === option.value;
          return (
            <label
              className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-600/15 ${
                checked ? "border-brand-600 bg-brand-50" : "border-line bg-white hover:border-brand-600"
              } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
              key={option.value}
            >
              <input
                checked={checked}
                className="size-4 shrink-0 accent-brand-600"
                disabled={disabled}
                name={name}
                onChange={() => onPick(option.value)}
                type="radio"
                value={option.value}
              />
              <span className="min-w-0">
                <span className={`block text-sm font-semibold ${checked ? "text-brand-600" : "text-ink"}`}>{option.label}</span>
                <span className="block text-xs text-ink-subtle">{option.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Sign-up identity. First the member type: a general member is PEA staff (employee code, checked
 * live against the association directory) or an outsider (number of an active member who vouches);
 * an instructor needs neither. Staff confirm the type with the approval.
 */
export function MembershipApplicantFields({
  defaultEmployeeCode,
  defaultKind,
  defaultSponsorCode,
  defaultType,
  disabled,
  inputClassName,
  kindLocked,
}: {
  defaultEmployeeCode?: string | null;
  defaultKind: MemberKind;
  defaultSponsorCode?: string | null;
  defaultType: ApplicantType;
  disabled?: boolean;
  inputClassName: string;
  /** already an instructor: only staff change it back */
  kindLocked?: boolean;
}) {
  const [kind, setKind] = useState<MemberKind>(defaultKind);
  const [type, setType] = useState<ApplicantType>(defaultType);

  return (
    <div className="grid content-start gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2 sm:max-w-md">
        {kindLocked ? (
          <p className="text-sm text-ink">
            ประเภทสมาชิก <span className="font-semibold">ผู้สอน</span>
            <span className={fieldHint}>หากต้องการเปลี่ยนประเภท กรุณาติดต่อเจ้าหน้าที่</span>
          </p>
        ) : (
          <Choice disabled={disabled} legend="ประเภทสมาชิก" name="memberKind" onPick={setKind} options={kinds} value={kind} />
        )}
      </div>

      {kind === "instructor" ? (
        <label className="block">
          <span className={fieldLabel}>รหัสพนักงาน</span>
          <EmployeeCodeChecker defaultValue={defaultEmployeeCode} disabled={disabled} inputClassName={inputClassName} key="optional" optional />
          <span className={fieldHint}>เฉพาะผู้สอนที่เป็นพนักงาน กฟภ. ไม่ใช่พนักงานให้เว้นว่าง</span>
        </label>
      ) : (
        <>
          <Choice disabled={disabled} legend="ประเภทผู้สมัคร" name="applicantType" onPick={setType} options={applicants} value={type} />
          {type === "staff" ? (
            <label className="block">
              <span className={fieldLabel}>
                รหัสพนักงาน<Required />
              </span>
              <EmployeeCodeChecker defaultValue={defaultEmployeeCode} disabled={disabled} inputClassName={inputClassName} key="required" />
            </label>
          ) : (
            <label className="block">
              <span className={fieldLabel}>
                เลขสมาชิกผู้รับรอง<Required />
              </span>
              <input
                autoCapitalize="characters"
                autoComplete="off"
                className={`${inputClassName} uppercase`}
                data-required-message="กรุณากรอกเลขสมาชิกผู้รับรอง"
                defaultValue={defaultSponsorCode ?? ""}
                disabled={disabled}
                maxLength={20}
                name="sponsorCode"
                placeholder="เช่น PEAGC-0012"
                required
                spellCheck={false}
              />
              <span className={fieldHint}>สมาชิกชมรมที่มีสถานะใช้งาน 1 ท่านเป็นผู้รับรอง และเจ้าหน้าที่จะพิจารณาอนุมัติ</span>
            </label>
          )}
        </>
      )}
      {kind === "instructor" && !kindLocked ? (
        <p className="self-center text-sm text-ink-muted">เจ้าหน้าที่จะตรวจสอบก่อนเปิดหน้าผู้สอนให้บัญชีนี้</p>
      ) : null}
    </div>
  );
}
