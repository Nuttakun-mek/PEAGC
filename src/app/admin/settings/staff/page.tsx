import Link from "next/link";
import { ArrowLeft, ShieldCheck, UserMinus, UserPlus } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { GRANTABLE_STAFF_ROLES, groupStaff, isGrantableStaffRole, managerCount, type StaffPerson, type StaffRoleRow, staffRoleScope } from "@/lib/auth/staff-roles";
import { formatThaiDateShort } from "@/lib/display";
import { roleLabels } from "@/lib/labels";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { grantStaffRole, revokeStaffRole } from "./actions";

type PageProps = { searchParams: Promise<{ bypass?: string; status?: string }> };

const statusMessages: Record<string, string> = {
  "staff-failed": "บันทึกไม่สำเร็จ กรุณาลองใหม่",
  "staff-forbidden": "ให้หรือถอนสิทธิ์ได้เฉพาะผู้ดูแลชมรม",
  "staff-granted": "ให้สิทธิ์แล้ว ผู้ได้รับสิทธิ์จะเห็นเมนูใหม่เมื่อเปิดหน้าครั้งถัดไป",
  "staff-last-manager": "ถอนไม่ได้: ชมรมต้องมีผู้ดูแลชมรมอย่างน้อย 1 คน ให้สิทธิ์ผู้ดูแลแก่อีกคนก่อน",
  "staff-member-not-found": "ไม่พบสมาชิกเลขนี้ในชมรม พิมพ์เลขสมาชิก เช่น PEAGC-0101 หรือเลือกจากรายการ",
  "staff-missing": "กรุณาเลือกสมาชิกและสิทธิ์",
  "staff-no-login": "สมาชิกคนนี้ยังไม่มีบัญชีเข้าสู่ระบบ ให้สมัครบัญชีก่อน",
  "staff-not-active": "ให้สิทธิ์ได้เฉพาะสมาชิกที่ใช้งานอยู่",
  "staff-revoked": "ถอนสิทธิ์แล้ว",
  "staff-role-not-allowed": "สิทธิ์นี้ให้จากหน้านี้ไม่ได้",
  "staff-unchanged": "ไม่มีอะไรเปลี่ยน สมาชิกคนนี้มีหรือไม่มีสิทธิ์นี้อยู่แล้ว",
};

const successStatuses = new Set(["staff-granted", "staff-revoked"]);

/** Preview (bypass mode): no real names. */
function sampleStaff(): StaffPerson[] {
  return groupStaff([
    { email: null, full_name: "ผู้ดูแลตัวอย่าง", granted_at: "2026-12-01T03:00:00Z", granted_by_name: null, member_code: "PEAGC-0001", member_id: "sample-1", role_key: "club_admin", user_id: "sample-1" },
    { email: null, full_name: "กรรมการตัวอย่าง", granted_at: "2026-12-10T03:00:00Z", granted_by_name: "ผู้ดูแลตัวอย่าง", member_code: "PEAGC-0002", member_id: "sample-2", role_key: "committee", user_id: "sample-2" },
  ]);
}

/**
 * "สิทธิ์เจ้าหน้าที่": who may open the admin pages and what each role opens. A club manager gives
 * a role to an active member with a login, or takes it back; the club always keeps one manager.
 */
export default async function StaffRolesPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: "/admin/settings/staff", requiredRole: "admin", searchParams: params });
  await requireAdminArea("settings", access);

  let people: StaffPerson[] = [];
  let candidates: Array<{ code: string; name: string }> = [];
  let canManage = false;
  let loadError: { labels: string[]; outdated: boolean } | null = null;
  let me: string | null = null;

  if (access.isBypass) {
    people = sampleStaff();
  } else {
    const staff = await getStaffClub(["platform_owner", "club_admin"]);
    if (staff.status === "ok") {
      canManage = true;
      me = staff.userId;
      const [rolesResult, membersResult] = await Promise.all([
        staff.supabase.rpc("club_staff_roles"),
        staff.supabase
          .from("members")
          .select("member_code, full_name")
          .eq("club_id", staff.clubId)
          .eq("status", "active")
          .is("archived_at", null)
          .not("user_id", "is", null)
          .not("member_code", "is", null)
          .order("member_code", { ascending: true })
          .limit(2000),
      ]);
      if (rolesResult.error) {
        logDbError("admin.staff roles", rolesResult.error);
        loadError = { labels: ["สิทธิ์เจ้าหน้าที่"], outdated: classifyDbError(rolesResult.error) === "schema-outdated" };
      }
      people = groupStaff((rolesResult.data ?? []) as StaffRoleRow[]);
      candidates = ((membersResult.data ?? []) as Array<{ full_name: string; member_code: string }>).map((row) => ({ code: row.member_code, name: row.full_name }));
    }
  }

  const managers = managerCount(people);
  const statusMessage = params.status ? statusMessages[params.status] : null;
  const off = access.isBypass || !canManage;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto grid w-full max-w-4xl gap-5">
        <Link
          className="-ml-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-brand-600 hover:underline"
          href={`/admin/settings${access.isBypass ? "?bypass=admin" : ""}`}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          ตั้งค่าชมรม
        </Link>
        <PageHeader description="ใครเข้าหน้าผู้ดูแลได้ และแต่ละสิทธิ์เปิดเมนูไหน ทุกการเปลี่ยนแปลงบันทึกในประวัติการทำงาน" title="สิทธิ์เจ้าหน้าที่" />

        {statusMessage ? (
          <StatusBanner floating tone={successStatuses.has(params.status ?? "") ? "success" : toneForStatus(params.status)}>
            {statusMessage}
          </StatusBanner>
        ) : null}
        {access.isBypass ? <StatusBanner tone="warning">โหมดทดลอง: รายชื่อเป็นตัวอย่าง กดเปลี่ยนไม่ได้</StatusBanner> : null}
        {!access.isBypass && !canManage ? <StatusBanner tone="info">ดูได้อย่างเดียว ให้หรือถอนสิทธิ์ได้เฉพาะผู้ดูแลชมรม</StatusBanner> : null}
        <LoadErrorBanner className="" error={loadError} />
        {canManage && managers === 1 ? (
          <StatusBanner title="มีผู้ดูแลชมรมคนเดียว" tone="warning">
            ถ้าบัญชีนี้เข้าไม่ได้ จะไม่มีใครจัดการชมรมได้ ควรให้สิทธิ์ผู้ดูแลชมรมแก่อีกอย่างน้อย 1 คน
          </StatusBanner>
        ) : null}

        <section aria-labelledby="grant-title" className={card}>
          <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="grant-title">
            <UserPlus aria-hidden="true" className="size-5 text-brand-600" />
            ให้สิทธิ์
          </h2>
          <p className="mt-1 text-sm text-ink-muted">เลือกสมาชิกที่ใช้งานอยู่และมีบัญชีเข้าสู่ระบบ ให้ได้หลายสิทธิ์ต่อคน</p>
          <form action={grantStaffRole} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end">
            <label className="block">
              <span className={fieldLabel}>สมาชิก</span>
              <input
                autoComplete="off"
                className={fieldInputClass("md")}
                data-required-message="พิมพ์เลขสมาชิกหรือเลือกจากรายการ"
                disabled={off}
                list="staff-candidates"
                name="member"
                placeholder="พิมพ์เลขหรือชื่อ เช่น PEAGC-0101"
                required
              />
              <datalist id="staff-candidates">
                {candidates.map((candidate) => (
                  <option key={candidate.code} value={`${candidate.code} · ${candidate.name}`} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className={fieldLabel}>สิทธิ์</span>
              <select className={fieldInputClass("md")} defaultValue="committee" disabled={off} name="role" required>
                {GRANTABLE_STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role] ?? role}
                  </option>
                ))}
              </select>
            </label>
            <SubmitButton className={`${buttonClass("primary")} w-full sm:w-auto`} disabled={off} pendingText="กำลังให้สิทธิ์...">
              <UserPlus aria-hidden="true" className="size-4" />
              ให้สิทธิ์
            </SubmitButton>
          </form>
          <dl className="mt-4 grid gap-x-4 gap-y-2 border-t border-line pt-4 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
            {GRANTABLE_STAFF_ROLES.map((role) => (
              <div className="contents" key={role}>
                <dt className="font-semibold text-ink">{roleLabels[role] ?? role}</dt>
                <dd className="text-ink-muted max-sm:mb-1">{staffRoleScope[role]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-ink-subtle">สิทธิ์ผู้สอนตั้งที่ รายชื่อสมาชิก &gt; แก้ไข &gt; ประเภทสมาชิก</p>
        </section>

        <section aria-labelledby="staff-title" className={card}>
          <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="staff-title">
            <ShieldCheck aria-hidden="true" className="size-5 text-brand-600" />
            เจ้าหน้าที่ปัจจุบัน <span className="tabular-nums">{people.length.toLocaleString("th-TH")}</span> คน
          </h2>
          {people.length ? (
            <ul className="mt-3 divide-y divide-line">
              {people.map((person) => (
                <li className="grid gap-2 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4" data-staff={person.userId} key={person.userId}>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {person.fullName}
                      {person.userId === me ? <span className="ml-1.5 text-xs font-normal text-ink-subtle">(คุณ)</span> : null}
                    </p>
                    <p className="text-sm text-ink-muted">{person.memberCode ?? "ไม่มีข้อมูลสมาชิก"}</p>
                  </div>
                  <ul className="flex flex-wrap gap-2">
                    {person.roles.map((role) => (
                      <li className="flex min-h-11 items-center gap-1 rounded-lg border border-line bg-canvas py-1 pl-3 pr-1 text-sm" key={role.key}>
                        <span className="min-w-0">
                          <span className="font-semibold text-ink">{roleLabels[role.key] ?? role.key}</span>
                          <span className="block text-xs text-ink-subtle">
                            ตั้งแต่ {formatThaiDateShort(role.grantedAt)}
                            {role.grantedBy ? ` · โดย ${role.grantedBy}` : ""}
                          </span>
                        </span>
                        {isGrantableStaffRole(role.key) && person.memberId && !off ? (
                          <form action={revokeStaffRole}>
                            <input name="memberId" type="hidden" value={person.memberId} />
                            <input name="role" type="hidden" value={role.key} />
                            <ConfirmSubmitButton
                              aria-label={`ถอนสิทธิ์${roleLabels[role.key] ?? role.key}ของ ${person.fullName}`}
                              className="inline-flex size-11 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-danger-bg hover:text-danger"
                              confirmLabel="ถอนสิทธิ์"
                              message={`${person.fullName} จะเข้าเมนูของ${roleLabels[role.key] ?? role.key}ไม่ได้อีก (${staffRoleScope[role.key]})`}
                              title={`ถอนสิทธิ์${roleLabels[role.key] ?? role.key}?`}
                            >
                              <UserMinus aria-hidden="true" className="size-4" />
                            </ConfirmSubmitButton>
                          </form>
                        ) : role.key === "platform_owner" ? (
                          <StatusBadge tone="neutral">ตั้งจากระบบ</StatusBadge>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-ink-muted">ยังไม่มีเจ้าหน้าที่</p>
          )}
        </section>
      </section>
    </main>
  );
}
