import Link from "next/link";
import { ArrowLeft, BadgeCheck, Check, ChevronDown, KeyRound } from "lucide-react";

import { savePersonalProfile } from "@/app/profile/actions";
import { MembershipConsentFields, MembershipIdentityFields, MembershipPrivacyPanel } from "@/components/membership-profile";
import { AvatarCropInput } from "@/components/avatar-crop-input";
import { MemberAvatar } from "@/components/member-avatar";
import { PlatformOpenHash } from "@/components/platform-open-hash";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { splitFullName } from "@/lib/membership/applicant-name";
import { loadMembershipSettings } from "@/lib/membership/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { orUnset } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { HANDICAP_MAX, HANDICAP_MIN, PHONE_ERROR, PHONE_PATTERN } from "@/lib/validation";

type ProfilePageProps = {
  searchParams: Promise<{ bypass?: string; status?: string }>;
};

const SaveIcon = appIcons.save;

const statusMessages: Record<string, string> = {
  "account-created": "สร้างบัญชีเรียบร้อยแล้ว กรุณากรอกใบสมัครสมาชิก",
  "avatar-too-large": "ไฟล์รูปโปรไฟล์ต้องมีขนาดไม่เกิน 5 MB",
  "avatar-upload-failed": "อัปโหลดรูปโปรไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "invalid-avatar-type": "รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP",
  "member-code-failed": "ไม่สามารถออกเลขสมาชิกได้ กรุณาลองใหม่อีกครั้ง",
  "member-failed": "บันทึกข้อมูลสมาชิกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "missing-required": "กรุณากรอกข้อมูลในช่องที่มีเครื่องหมาย * ให้ครบถ้วน",
  "no-club": "ระบบยังไม่เปิดรับสมัครสมาชิก กรุณาติดต่อเจ้าหน้าที่",
  "pending-review": "ส่งใบสมัครเรียบร้อยแล้ว อยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบ",
  "profile-failed": "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "text-corrupted": "ข้อความภาษาไทยไม่ถูกต้อง (แสดงเป็น ???) กรุณาพิมพ์ใหม่อีกครั้ง",
  "phone-invalid": PHONE_ERROR,
  "handicap-invalid": `แฮนดิแคปต้องเป็นตัวเลขระหว่าง ${HANDICAP_MIN} ถึง ${HANDICAP_MAX}`,
  "employee-code-taken": "รหัสพนักงานนี้ถูกใช้สมัครสมาชิกแล้ว หากเป็นรหัสของท่าน กรุณาติดต่อเจ้าหน้าที่",
  "consent-required": "กรุณาให้ความยินยอมในการเก็บรวบรวมและใช้ข้อมูลส่วนบุคคลก่อนส่งใบสมัคร",
  "delete-already-requested": "ท่านได้ส่งคำขอลบข้อมูลไว้แล้ว อยู่ระหว่างรอเจ้าหน้าที่ดำเนินการ",
  "delete-request-failed": "ส่งคำขอลบข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "delete-requested": "ส่งคำขอลบข้อมูลเรียบร้อยแล้ว เจ้าหน้าที่จะติดต่อกลับ",
  "delete-unavailable": "ไม่สามารถส่งคำขอลบข้อมูลผ่านหน้านี้ได้ กรุณาติดต่อเจ้าหน้าที่",
  "sponsor-not-found": "ไม่พบเลขสมาชิกผู้รับรอง หรือผู้รับรองไม่ได้อยู่ในสถานะใช้งาน กรุณาตรวจสอบอีกครั้ง",
  "sponsor-required": "ผู้สมัครประเภทบุคคลภายนอกต้องระบุเลขสมาชิกผู้รับรอง",
};

const inputClass = fieldInputClass("lg");

/** Visible "required" mark after a label; the input itself carries `required`. */
function Required() {
  return (
    <span aria-hidden="true" className="text-danger">
      {" "}*
    </span>
  );
}

/** One part of the application card: a short heading, then its fields. */
function Section({ children, description, title }: { children: React.ReactNode; description?: React.ReactNode; title: string }) {
  return (
    <section className="grid gap-4 p-4 sm:p-6">
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-ink-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** The club's "approve automatically when the directory matches" switch (on unless an admin turned it off). */
async function clubAutoApproves() {
  try {
    const admin = createAdminClient();
    const { data: club } = await admin
      .from("clubs")
      .select("id")
      .eq("status", "active")
      .is("archived_at", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    const { settings } = await loadMembershipSettings(admin, club?.id);
    return settings.autoApprove;
  } catch {
    return true;
  }
}

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const params = await searchParams;
  const access = await resolveAccess({
    allowBypassRole: "member",
    nextPath: "/profile",
    requiredRole: "member",
    searchParams: params,
  });
  const supabase = access.isBypass ? null : await createClient();
  const [{ data: profile }, { data: member }] = supabase
    ? await Promise.all([
        supabase
          .from("profiles")
          .select("display_name, phone, line_id")
          .eq("id", access.userId)
          .maybeSingle(),
        supabase
          .from("members")
          .select(
            "avatar_url, title_prefix, first_name, last_name, full_name, nickname, phone, employee_code, position, work_line, bureau, division, department, section, affiliation, organization, handicap, skill_level, status, employee_match_status, association_member_type, association_member_code, association_membership_status",
          )
          .eq("user_id", access.userId)
          .maybeSingle(),
      ])
    : [{ data: null }, { data: null }];

  const statusMessage = params.status ? statusMessages[params.status] : null;
  const isFirstTime = !member;
  const isActive = member?.status === "active";
  const steps = [
    { done: true, label: "สร้างบัญชี" },
    { current: !isActive, done: Boolean(member), label: "กรอกใบสมัคร" },
    { current: member?.status === "pending_verification", done: isActive, label: "ตรวจสอบข้อมูล" },
    { done: isActive, label: "อนุมัติ" },
  ];
  const backHref = access.isBypass ? "/member?bypass=member" : "/member";
  const avatarName = member?.full_name || profile?.display_name || access.displayName;
  const storedName = splitFullName(member?.full_name ?? profile?.display_name);
  const hasGolfDetails = member?.handicap != null || Boolean(member?.skill_level) || Boolean(member?.organization);
  const autoApprove = isFirstTime && !access.isBypass ? await clubAutoApproves() : true;
  // Teaching-pro request (migration 20261219120000); unknown before it is applied.
  let coachRequest: string | null = null;
  if (supabase && member) {
    const { data: coachRow, error: coachError } = await supabase.from("members").select("coach_request_status").eq("user_id", access.userId).maybeSingle();
    if (!coachError) coachRequest = (coachRow?.coach_request_status as string | null) ?? null;
  }
  const off = access.isBypass;

  return (
    <main className="min-h-screen bg-canvas px-4 py-5 text-ink sm:py-8">
      <div className="mx-auto w-full max-w-3xl">
        <Link className="inline-flex h-9 items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline" href={backHref}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          หน้าสมาชิก
        </Link>

        <div className="mt-1">
          <PageHeader
            actions={
              access.isBypass ? null : (
                <Link className={buttonClass("secondary", "sm")} href="/account/password">
                  <KeyRound className="size-4" aria-hidden="true" />
                  เปลี่ยนรหัสผ่าน
                </Link>
              )
            }
            description={
              isFirstTime
                ? "กรุณากรอกข้อมูลให้ครบถ้วน ช่องที่มีเครื่องหมาย * เป็นข้อมูลที่จำเป็น"
                : "แก้ไขข้อมูลการติดต่อและข้อมูลกอล์ฟได้ตลอดเวลา"
            }
            title={isFirstTime ? "สมัครสมาชิก" : "ข้อมูลสมาชิก"}
          />
        </div>

        {/* Application progress: only until the member is approved. */}
        {isActive ? null : (
          <ol aria-label="ขั้นตอนการสมัคร" className="mt-4 grid grid-cols-4 gap-1">
            {steps.map((step, index) => (
              <li className="flex flex-col items-center gap-1.5 text-center" key={step.label}>
                <div className="flex w-full items-center">
                  <span className={`h-0.5 flex-1 ${index === 0 ? "opacity-0" : step.done || step.current ? "bg-brand-600" : "bg-line"}`} />
                  <span
                    aria-current={step.current ? "step" : undefined}
                    className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${step.done ? "bg-brand-600 text-white" : step.current ? "border-2 border-gold-500 bg-white text-gold-ink ring-4 ring-gold-500/15" : "border-2 border-line bg-white text-ink-subtle"}`}
                  >
                    {step.done ? <Check className="size-3.5" aria-hidden="true" /> : index + 1}
                  </span>
                  <span className={`h-0.5 flex-1 ${index === steps.length - 1 ? "opacity-0" : step.done ? "bg-brand-600" : "bg-line"}`} />
                </div>
                <span className={`text-xs ${step.current || step.done ? "font-semibold text-ink" : "font-medium text-ink-subtle"}`}>
                  {step.label}
                  {step.done ? <span className="sr-only"> (เสร็จแล้ว)</span> : null}
                </span>
              </li>
            ))}
          </ol>
        )}

        {statusMessage ? (
          <StatusBanner className="mt-4" floating tone={params.status === "account-created" ? "success" : toneForStatus(params.status)}>
            {statusMessage}
          </StatusBanner>
        ) : null}

        {access.isBypass ? (
          <StatusBanner className="mt-4" tone="warning">โหมดตัวอย่าง ระบบจะไม่บันทึกข้อมูล กรุณาเข้าสู่ระบบเพื่อสมัครสมาชิก</StatusBanner>
        ) : member?.status === "pending_verification" ? (
          <StatusBanner className="mt-4" title="อยู่ระหว่างการตรวจสอบ" tone="warning">
            ข้อมูลยังไม่ตรงกับฐานสมาชิกสมาคม กรุณาตรวจสอบรหัสพนักงานและชื่อ-นามสกุล หรือรอเจ้าหน้าที่ตรวจสอบและอนุมัติ
          </StatusBanner>
        ) : null}

        <form action={savePersonalProfile} className="mt-4 divide-y divide-line rounded-xl border border-line bg-white shadow-card">
          <Section description="ระบุชื่อ-นามสกุลจริงโดยไม่ต้องใส่คำนำหน้าชื่อ" title="ข้อมูลผู้สมัคร">
            <AvatarCropInput
              disabled={off}
              hasCurrent={Boolean(member?.avatar_url)}
              name="avatar"
              preview={<MemberAvatar avatarUrl={member?.avatar_url} displayName={avatarName} size="small" />}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={fieldLabel}>
                  ชื่อ<Required />
                </span>
                <input
                  autoComplete="given-name"
                  className={inputClass}
                  data-required-message="กรุณากรอกชื่อ"
                  defaultValue={member?.first_name ?? storedName.first}
                  disabled={off}
                  maxLength={100}
                  name="firstName"
                  placeholder="เช่น สมชาย"
                  required
                />
              </label>
              <label className="block">
                <span className={fieldLabel}>
                  นามสกุล<Required />
                </span>
                <input
                  autoComplete="family-name"
                  className={inputClass}
                  data-required-message="กรุณากรอกนามสกุล"
                  defaultValue={member?.last_name ?? storedName.last}
                  disabled={off}
                  maxLength={100}
                  name="lastName"
                  placeholder="เช่น ใจดี"
                  required
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className={fieldLabel}>
                  ชื่อเล่น<Required />
                </span>
                <input
                  autoComplete="nickname"
                  className={inputClass}
                  data-required-message="กรุณากรอกชื่อเล่น"
                  defaultValue={member?.nickname ?? ""}
                  disabled={off}
                  maxLength={50}
                  name="nickname"
                  required
                />
              </label>
              <label className="block">
                <span className={fieldLabel}>
                  เบอร์โทรศัพท์มือถือ<Required />
                </span>
                <input
                  autoComplete="tel"
                  className={`${inputClass} tabular-nums`}
                  data-invalid-message={PHONE_ERROR}
                  data-required-message="กรุณากรอกเบอร์โทรศัพท์มือถือ"
                  defaultValue={(profile?.phone ?? member?.phone ?? "").replace(/\D/g, "")}
                  disabled={off}
                  inputMode="numeric"
                  maxLength={10}
                  name="phone"
                  pattern={PHONE_PATTERN}
                  placeholder="0812345678"
                  required
                />
                <span className={fieldHint}>ตัวเลข 10 หลัก ขึ้นต้นด้วย 0</span>
              </label>
              <label className="block">
                <span className={fieldLabel}>
                  LINE ID<Required />
                </span>
                <input
                  autoCapitalize="off"
                  autoComplete="off"
                  className={inputClass}
                  data-required-message="กรุณากรอก LINE ID"
                  defaultValue={profile?.line_id ?? ""}
                  disabled={off}
                  maxLength={50}
                  name="lineId"
                  required
                  spellCheck={false}
                />
              </label>
            </div>
          </Section>

          <Section
            description="ระบบจะตรวจสอบชื่อ-นามสกุลและรหัสพนักงานกับฐานสมาชิกสมาคม และดึงข้อมูลตำแหน่งและสังกัดให้โดยอัตโนมัติ"
            title="การยืนยันตัวตน"
          >
            <MembershipIdentityFields
              defaultEmployeeCode={member?.employee_code}
              disabled={off}
              inputClassName={inputClass}
              userId={access.userId}
            />

            {member?.employee_match_status === "matched" ? (
              <div className="rounded-lg border border-success/20 bg-success-bg p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-success">
                  <BadgeCheck className="size-4" aria-hidden="true" /> ยืนยันตัวตนแล้ว
                </p>
                <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    ["ชื่อตามทะเบียน", [member.title_prefix, member.first_name, member.last_name].filter(Boolean).join(" ")],
                    ["ประเภทสมาชิกสมาคม", member.association_member_type],
                    ["รหัสสมาชิกสมาคม", member.association_member_code],
                    ["ตำแหน่ง", member.position],
                    ["สายงาน", member.work_line],
                    ["สำนัก", member.bureau],
                    ["ฝ่าย", member.division],
                    ["กอง", member.department],
                    ["แผนก", member.section],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs font-medium text-ink-subtle">{label}</dt>
                      <dd className="mt-0.5 font-semibold text-ink">{orUnset(value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </Section>

          {/* Optional: folded away on a new application so the required fields come first. */}
          <details className="group p-4 sm:p-6" open={hasGolfDetails}>
            <summary className="flex cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span>
                <span className="text-base font-semibold text-ink">ข้อมูลกอล์ฟ</span>{" "}
                <span className="text-sm text-ink-muted">(ไม่บังคับ)</span>
                <span className="mt-0.5 block text-sm text-ink-muted">ใช้สำหรับการจัดกลุ่มออกรอบและจัดชั้นเรียน</span>
              </span>
              <ChevronDown className="mt-1 size-5 shrink-0 text-ink-subtle transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className={fieldLabel}>แฮนดิแคป</span>
                <input
                  className={`${inputClass} tabular-nums`}
                  defaultValue={member?.handicap ?? ""}
                  disabled={off}
                  inputMode="decimal"
                  max={HANDICAP_MAX}
                  min={HANDICAP_MIN}
                  name="handicap"
                  placeholder="เช่น 18.5"
                  step="0.1"
                  type="number"
                />
              </label>
              <label className="block">
                <span className={fieldLabel}>ระดับฝีมือ</span>
                <select className={inputClass} defaultValue={member?.skill_level ?? ""} disabled={off} name="skillLevel">
                  <option value="">ไม่ระบุ</option>
                  <option value="beginner">เริ่มต้น</option>
                  <option value="intermediate">ปานกลาง</option>
                  <option value="advanced">ชำนาญ</option>
                </select>
              </label>
              <label className="block">
                <span className={fieldLabel}>หน่วยงาน/บริษัท</span>
                <input className={inputClass} defaultValue={member?.organization ?? ""} disabled={off} name="organization" />
              </label>
            </div>
            {coachRequest === "approved" ? (
              <p className="mt-4 text-sm font-medium text-success">ท่านได้รับสิทธิ์ผู้สอนแล้ว ดูคาบที่สอนและเช็คชื่อผู้เรียนได้ที่หน้าผู้สอน</p>
            ) : coachRequest === "requested" ? (
              <p className="mt-4 text-sm font-medium text-warning">ส่งคำขอสิทธิ์ผู้สอนแล้ว อยู่ระหว่างรอเจ้าหน้าที่ยืนยัน</p>
            ) : (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
                <input className="mt-0.5 size-5 shrink-0 accent-brand-600" disabled={off} name="coachRequest" type="checkbox" value="yes" />
                <span className="text-sm text-ink">
                  ข้าพเจ้าเป็นโปรผู้สอนกอล์ฟ และขอสิทธิ์ผู้สอนในระบบ <span className="whitespace-nowrap text-ink-muted">(ไม่บังคับ)</span>
                  <span className="block text-ink-muted">เจ้าหน้าที่จะตรวจสอบก่อนเปิดสิทธิ์ผู้สอนในบัญชีเดียวกันนี้</span>
                </span>
              </label>
            )}
          </details>

          <MembershipConsentFields disabled={off} userId={access.userId} />

          <div className="flex flex-col gap-3 rounded-b-xl bg-canvas/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            {isFirstTime ? (
              <p className="text-sm text-ink-muted sm:max-w-md">
                {autoApprove
                  ? "หากข้อมูลตรงกับฐานสมาชิกสมาคม ระบบจะอนุมัติสมาชิกโดยอัตโนมัติ หากไม่ตรงหรือระบบไม่มีข้อมูล จะต้องรอเจ้าหน้าที่ตรวจสอบข้อมูลและอนุมัติ"
                  : "เจ้าหน้าที่จะตรวจสอบข้อมูลและอนุมัติการสมัครสมาชิก"}
              </p>
            ) : (
              <span className="hidden sm:block" />
            )}
            <SubmitButton
              className={`${buttonClass("primary", "lg")} w-full shrink-0 sm:w-auto`}
              disabled={off}
              pendingText={isFirstTime ? "กำลังส่งใบสมัคร..." : "กำลังบันทึก..."}
            >
              <SaveIcon className="size-4" aria-hidden="true" />
              {isFirstTime ? "สมัครสมาชิก" : "บันทึกข้อมูล"}
            </SubmitButton>
          </div>
        </form>

        <MembershipPrivacyPanel isBypass={access.isBypass} userId={access.userId} />
        {/* Opens the folded "ข้อมูลส่วนตัวของฉัน" row for links ending in #privacy. */}
        <PlatformOpenHash />
      </div>
    </main>
  );
}
