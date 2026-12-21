import { ArrowLeft, Eye } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MemberHome } from "@/app/member/member-home";
import { LookOnly } from "@/components/look-only";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass } from "@/components/ui/styles";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { type AccessContext, resolveAccess } from "@/lib/auth/access";
import { isMemberId } from "@/lib/members/member-360-load";
import { loadMemberHome } from "@/lib/members/member-home";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "ดูแบบสมาชิก" };

type PageProps = { params: Promise<{ memberId: string }>; searchParams: Promise<{ bypass?: string }> };

/** Roles that may read payment records (payments_select_by_finance). */
const PAYMENT_ROLES = ["platform_owner", "club_admin", "finance_officer", "auditor"];

const reasons = {
  failed: "โหลดหน้าของสมาชิกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "no-access": "บัญชีนี้ไม่มีสิทธิ์ดูหน้าของสมาชิกคนนี้",
  "no-login": "สมาชิกคนนี้ยังไม่มีบัญชีเข้าสู่ระบบ จึงยังไม่มีหน้าสมาชิกให้ดู",
};

/** "ดูแบบสมาชิก": the member's real home page, for staff to look at. Staff stay signed in as themselves. */
export default async function MemberViewPage({ params, searchParams }: PageProps) {
  const [{ memberId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: `/admin/members/${memberId}/view`,
    requiredRole: "admin",
    searchParams: query,
  });
  await requireAdminArea("members", access);

  let name = "สมาชิกทดลอง";
  let body: React.ReactNode = null;
  let problem: string | null = null;

  if (access.isBypass || !access.clubId) {
    body = <MemberHome access={{ ...access, displayName: name, role: "member" }} params={{}} />;
  } else {
    if (!isMemberId(memberId)) notFound();
    const supabase = await createClient();
    const { data: member } = await supabase
      .from("members")
      .select("id, user_id, full_name")
      .eq("id", memberId)
      .eq("club_id", access.clubId)
      .is("archived_at", null)
      .maybeSingle();
    if (!member) notFound();
    name = member.full_name;
    const home = await loadMemberHome(supabase, member.id);
    if (!home.data) {
      problem = reasons[home.reason ?? "failed"];
    } else {
      const [roleKeys, { data: profile }] = await Promise.all([
        getSessionRoleKeys(access.clubId),
        // Members read only their own profile row; the member was checked above.
        createAdminClient().from("profiles").select("display_name, phone").eq("id", member.user_id).maybeSingle(),
      ]);
      const theirs: AccessContext = {
        clubId: access.clubId,
        displayName: member.full_name,
        email: null,
        isBypass: false,
        isProfileComplete: Boolean(profile?.display_name && profile?.phone),
        role: "member",
        userId: member.user_id,
      };
      body = <MemberHome access={theirs} params={{}} viewer={{ data: home.data, memberId: member.id, payments: roleKeys.some((role) => PAYMENT_ROLES.includes(role)) }} />;
    }
  }

  const back = `/admin/members/${memberId}${access.isBypass ? "?bypass=admin" : ""}`;
  return (
    <div>
      <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-brand-50 px-4 py-2.5 sm:px-6" data-view-bar>
        <p className="flex min-w-0 items-start gap-2 text-sm text-ink">
          <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-600" />
          <span>
            <span className="font-semibold">ดูแบบสมาชิก: {name}</span>
            <span className="block text-ink-muted">ดูได้อย่างเดียว ปุ่มและลิงก์ในหน้านี้กดไม่ได้</span>
          </span>
        </p>
        <Link className={buttonClass("secondary", "sm")} href={back}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          กลับไปข้อมูลสมาชิก
        </Link>
      </div>
      {problem ? (
        <div className="px-4 py-6 sm:px-6">
          <StatusBanner tone="warning">{problem}</StatusBanner>
        </div>
      ) : (
        <LookOnly note="ดูได้อย่างเดียว สมาชิกเป็นคนกดเอง">{body}</LookOnly>
      )}
    </div>
  );
}
