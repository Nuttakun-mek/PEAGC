import { GraduationCap } from "lucide-react";

import { decideCoachRequest } from "@/app/admin/members/coach-actions";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { classifyDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

const messages: Record<string, string> = {
  "coach-approved": "ยืนยันเป็นผู้สอนแล้ว เข้าหน้าผู้สอนได้ด้วยบัญชีเดิม และเลขสมาชิกเปลี่ยนเป็นรหัสผู้สอน",
  "coach-failed": "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "coach-forbidden": "บัญชีนี้ไม่มีสิทธิ์ยืนยันผู้สอน",
  "coach-no-login": "สมาชิกนี้ยังไม่มีบัญชีเข้าสู่ระบบ จึงยังเปิดสิทธิ์ผู้สอนไม่ได้",
  "coach-rejected": "บันทึกว่าไม่อนุมัติคำขอเป็นผู้สอนแล้ว",
};

/**
 * Member detail: the teaching-pro role (migration 20261219120000). Shows the member's request, if
 * any, and lets staff confirm it (or make any member with a login an instructor) or decline it.
 */
export async function MemberCoachRole({ isBypass, memberId, status }: { isBypass: boolean; memberId: string; status?: string }) {
  let request: { coach_decided_at: string | null; coach_request_status: string | null; coach_requested_at: string | null } | null = null;
  let isCoach = false;
  if (!isBypass) {
    const supabase = await createClient();
    const memberResult = await supabase.from("members").select("user_id, coach_request_status, coach_requested_at, coach_decided_at").eq("id", memberId).maybeSingle();
    // Staff may also have linked the login by email on the instructors tab, which leaves member_id empty.
    const login = memberResult.data?.user_id as string | null | undefined;
    const coaches = supabase.from("lesson_coaches").select("id").eq("status", "active").is("archived_at", null).limit(1);
    const coachResult = await (login ? coaches.or(`member_id.eq.${memberId},user_id.eq.${login}`) : coaches.eq("member_id", memberId));
    if (memberResult.error && classifyDbError(memberResult.error) === "schema-outdated") return null;
    request = memberResult.data ?? null;
    isCoach = Boolean(coachResult.data?.length);
  }
  const state = request?.coach_request_status ?? null;
  const message = status?.startsWith("coach-") ? messages[status] : null;

  return (
    <section aria-labelledby="member-coach-title" className={card} id="member-coach">
      <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="member-coach-title">
        <GraduationCap className="size-5 text-brand-600" aria-hidden="true" />
        ผู้สอน
      </h2>
      {message ? (
        <StatusBanner className="mt-3" tone={status === "coach-approved" || status === "coach-rejected" ? "success" : "error"}>
          {message}
        </StatusBanner>
      ) : null}
      <p className="mt-2 text-sm text-ink-muted">
        {isCoach || state === "approved"
          ? "เป็นผู้สอนแล้ว ใช้บัญชีสมาชิกเดิมเข้าหน้าผู้สอน แก้เลขได้ที่ รายชื่อสมาชิก > แก้ไข"
          : state === "requested"
            ? `ขอเป็นผู้สอนเมื่อ ${formatThaiDateTime(request?.coach_requested_at)} รอเจ้าหน้าที่ยืนยัน`
            : state === "rejected"
              ? `ไม่อนุมัติคำขอเมื่อ ${formatThaiDateTime(request?.coach_decided_at)}`
              : "ยังไม่ได้เป็นผู้สอน ตั้งแล้วเลขสมาชิกจะเปลี่ยนเป็นรหัสผู้สอน เช่น PEAGC-TP/GI-01"}
      </p>
      {isCoach || state === "approved" ? null : (
        <form action={decideCoachRequest} className="mt-3 flex flex-wrap gap-2">
          <input name="memberId" type="hidden" value={memberId} />
          <SubmitButton className={buttonClass("primary", "sm")} disabled={isBypass} name="decision" value="approve">
            {state === "requested" ? "ยืนยันเป็นผู้สอน" : "ตั้งเป็นผู้สอน"}
          </SubmitButton>
          {state === "requested" ? (
            <SubmitButton className={buttonClass("secondary", "sm")} disabled={isBypass} name="decision" value="reject">
              ไม่อนุมัติ
            </SubmitButton>
          ) : null}
        </form>
      )}
    </section>
  );
}

/** Members page: teaching-pro requests waiting for staff (hidden when there are none). */
export async function CoachRequestQueue({ clubId, isBypass }: { clubId: string | null; isBypass: boolean }) {
  if (isBypass || !clubId) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .select("id, full_name, nickname, member_code, coach_requested_at")
    .eq("club_id", clubId)
    .eq("coach_request_status", "requested")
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
      <p className="mt-1 text-sm text-ink-muted">สมาชิกที่แจ้งว่าเป็นโปรผู้สอน ยืนยันแล้วจะได้สิทธิ์ผู้สอนในบัญชีเดิม และใช้รหัสผู้สอนเป็นเลขสมาชิก</p>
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
              <input name="returnTo" type="hidden" value="list" />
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
