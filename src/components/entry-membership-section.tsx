import Link from "next/link";

import { joinFromEntry } from "@/app/profile/entry-actions";
import { MemberSection } from "@/components/member-section";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateLong } from "@/lib/display";
import { type EntryRecord, loadEntry } from "@/lib/entries/load";
import { bangkokDate } from "@/lib/entries/state";
import { appIcons } from "@/lib/icons";
import { normalizePersonName } from "@/lib/membership/matching";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeEmployeeCode } from "@/lib/validation";

const follows = "ใบสมัครนี้ การชำระเงิน และสกอร์จะเข้าบัญชีสมาชิกให้เอง";

/** This person's membership application, still undecided. A code alone proves nothing: the name has to match too. */
async function loadApplication({ event, values }: EntryRecord) {
  const { data } = await createAdminClient()
    .from("members")
    .select("full_name, review_returned_at")
    .eq("club_id", event.clubId)
    .eq("employee_code", normalizeEmployeeCode(values.employee_code))
    .eq("status", "pending_verification")
    .is("archived_at", null)
    .limit(1)
    .maybeSingle();
  return data && normalizePersonName(data.full_name) === normalizePersonName(`${values.first_name} ${values.last_name}`) ? data : null;
}

/** Joining the club: where this person's membership application stands, or the way to the prefilled form. */
export async function EntryMembershipSection({ token }: { token: string }) {
  const entry = await loadEntry(token);
  if (!entry || entry.erased || entry.registrationStatus === "cancelled") return null;
  const { event, linked, ref, registrationId } = entry;
  const application = linked ? null : await loadApplication(entry);

  if (linked || application) {
    const returned = Boolean(application?.review_returned_at);
    return (
      <MemberSection
        action={<StatusBadge tone={linked ? "success" : "warning"}>{linked ? "เป็นสมาชิกแล้ว" : returned ? "ต้องแก้ไข" : "รออนุมัติ"}</StatusBadge>}
        icon={appIcons.members}
        id="membership"
        title="สมาชิกชมรม"
      >
        <p className="text-base text-ink">
          {linked
            ? "ใบสมัครนี้อยู่ในบัญชีสมาชิกของคุณแล้ว"
            : returned
              ? "เจ้าหน้าที่ขอให้แก้ไขใบสมัครสมาชิก เข้าสู่ระบบเพื่อดูว่าต้องแก้อะไร"
              : `ส่งใบสมัครสมาชิกแล้ว รอเจ้าหน้าที่อนุมัติ จากนั้น${follows}`}
        </p>
        <Link
          className="inline-flex min-h-11 items-center text-sm font-medium text-brand-600 underline-offset-4 hover:underline"
          href={`/login?next=${encodeURIComponent(linked ? `/member/events/${registrationId}` : "/member")}`}
        >
          {linked ? "ดูในหน้าสมาชิก" : "เข้าสู่ระบบ"}
        </Link>
      </MemberSection>
    );
  }

  const needed = event.requireClubMember && event.eventDate >= bangkokDate(new Date());
  return (
    <MemberSection icon={appIcons.members} id="membership" title="สมัครสมาชิกชมรม">
      <div className="grid gap-3 text-base text-ink">
        <p>
          {needed ? (
            <strong className="font-semibold">ต้องเป็นสมาชิกชมรมก่อนวันแข่ง {formatThaiDateLong(event.eventDate)}</strong>
          ) : (
            "เป็นสมาชิกแล้วดูประวัติการแข่งขันและสถิติของตัวเองได้ และสมัครรายการต่อไปได้เร็วขึ้น"
          )}
        </p>
        <p>ระบบเติมข้อมูลจากใบสมัครนี้ให้ ใช้รหัสพนักงานและชื่อเดิม เมื่อชมรมอนุมัติแล้ว {follows}</p>
        <form action={joinFromEntry}>
          <input name="token" type="hidden" value={token} />
          <SubmitButton className={`${buttonClass(needed ? "primary" : "secondary", "lg")} w-full sm:w-auto`} pendingText="กำลังเปิดใบสมัครสมาชิก...">
            สมัครสมาชิกชมรม
          </SubmitButton>
        </form>
        <p className="text-sm text-ink-muted">เป็นสมาชิกอยู่แล้วแต่ยังเห็นข้อความนี้ ติดต่อเจ้าหน้าที่ชมรม แจ้งเลขที่ใบสมัคร {ref}</p>
      </div>
    </MemberSection>
  );
}
