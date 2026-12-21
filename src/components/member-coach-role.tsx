import { GraduationCap } from "lucide-react";

import { decideCoachRequest } from "@/app/admin/members/coach-actions";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { createClient } from "@/lib/supabase/server";

/**
 * Members page: approved members who changed their type to ผู้สอน themselves and wait for staff
 * (hidden when there are none). New applicants are on their approval card instead.
 */
export async function CoachRequestQueue({ clubId, isBypass }: { clubId: string | null; isBypass: boolean }) {
  if (isBypass || !clubId) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .select("id, full_name, nickname, member_code, coach_requested_at")
    .eq("club_id", clubId)
    .eq("coach_request_status", "requested")
    .eq("status", "active")
    .is("archived_at", null)
    .order("coach_requested_at", { ascending: true })
    .limit(50);
  if (error || !data?.length) return null;

  return (
    <section aria-labelledby="coach-requests-title" className="mt-6 scroll-mt-24 rounded-xl border border-line bg-white p-5 shadow-card" id="coach-requests">
      <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="coach-requests-title">
        <GraduationCap className="size-5 text-brand-600" aria-hidden="true" />
        คำขอเป็นผู้สอน <span className="tabular-nums">{data.length}</span> รายการ
      </h2>
      <p className="mt-1 text-sm text-ink-muted">สมาชิกที่ขอเปลี่ยนประเภทเป็นผู้สอน ยืนยันแล้วเข้าหน้าผู้สอนได้ด้วยบัญชีเดิม และใช้เลขผู้สอนเป็นเลขสมาชิก</p>
      <ul className="mt-3 grid gap-2">
        {data.map((row) => (
          <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm" key={row.id as string}>
            <span>
              <span className="font-semibold text-ink">{row.full_name as string}</span>
              {row.nickname ? <span className="text-ink-muted"> ({row.nickname as string})</span> : null}
              {row.member_code ? <span className="ml-1 tabular-nums text-ink-muted">{row.member_code as string}</span> : null}
              <span className="block text-xs text-ink-subtle">ขอเมื่อ {formatThaiDateTime(row.coach_requested_at as string)}</span>
            </span>
            <form action={decideCoachRequest} className="flex gap-2">
              <input name="memberId" type="hidden" value={row.id as string} />
              <SubmitButton className={buttonClass("primary", "sm")} name="decision" value="approve">
                ยืนยันเป็นผู้สอน
              </SubmitButton>
              <SubmitButton className={buttonClass("secondary", "sm")} name="decision" value="reject">
                ไม่อนุมัติ
              </SubmitButton>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
