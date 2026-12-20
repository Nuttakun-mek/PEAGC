import Link from "next/link";
import { KeyRound } from "lucide-react";

import { dismissPasswordRequest } from "@/app/admin/members/password-actions";
import { PasswordResetControl } from "@/components/member-password-reset";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass } from "@/components/ui/styles";
import { getSessionRoleKeys } from "@/lib/auth/admin-area";
import { formatPhone, formatThaiDateTime } from "@/lib/display";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type RequestRow = {
  contact: string;
  created_at: string;
  full_name: string | null;
  id: string;
  resolved_at: string | null;
  status: string;
  members: { full_name: string; id: string; member_code: string | null; phone: string | null; user_id: string | null } | null;
};

/** How long an answered request stays in the list. */
const ANSWERED_MINUTES = 15;

/**
 * Members page: "ลืมรหัสผ่าน" requests left on /forgot-password (migration 20261220090000), at the
 * top of the page while any are open. A club manager sets the temporary password right here; a
 * request that matched no member links to a search for what the person typed.
 */
export async function PasswordRequestQueue({ clubId, isBypass, suffix }: { clubId: string | null; isBypass: boolean; suffix: string }) {
  if (isBypass || !clubId) return null;
  const supabase = await createClient();
  // Just-answered requests stay for a while, so the temporary password does not vanish from the
  // screen when the page refreshes before staff have passed it on.
  const recent = new Date(new Date().getTime() - ANSWERED_MINUTES * 60_000).toISOString();
  const [{ data, error }, roleKeys] = await Promise.all([
    supabase
      .from("password_reset_requests")
      .select("id, contact, full_name, status, created_at, resolved_at, members(id, full_name, member_code, phone, user_id)")
      .eq("club_id", clubId)
      .or(`status.eq.pending,and(status.eq.done,resolved_at.gte.${recent})`)
      .order("created_at", { ascending: true })
      .limit(50),
    getSessionRoleKeys(clubId),
  ]);
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("admin.members password requests", error);
    return null;
  }
  const rows = (data ?? []) as unknown as RequestRow[];
  if (!rows.length) return null;
  const open = rows.filter((row) => row.status === "pending").length;
  const canReset = roleKeys.some((role) => role === "platform_owner" || role === "club_admin");

  return (
    <section aria-labelledby="password-requests-title" className="mt-6 scroll-mt-24 rounded-xl border border-warning/30 bg-white p-5 shadow-card" id="password-requests">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 font-semibold text-ink" id="password-requests-title">
            แจ้งลืมรหัสผ่าน <span className="tabular-nums">{open}</span> รายการ
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            โทรกลับหาสมาชิกตามเบอร์ที่ลงทะเบียนไว้เพื่อยืนยันตัวตน แล้วตั้งรหัสผ่านชั่วคราวให้ สมาชิกต้องตั้งรหัสใหม่เองเมื่อเข้าสู่ระบบ
            {canReset ? "" : " (ตั้งรหัสผ่านได้เฉพาะผู้ดูแลชมรม)"}
          </p>
          <ul className="mt-3 grid gap-3">
            {rows.map((row) => {
              const member = row.members;
              const searchHref = `/admin/members?q=${encodeURIComponent(row.full_name || row.contact)}${suffix ? `&${suffix.slice(1)}` : ""}`;
              return (
                <li className="grid gap-3 rounded-lg border border-line p-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center" key={row.id}>
                  <div className="min-w-0 text-sm">
                    {member ? (
                      <p>
                        <Link className="font-semibold text-ink hover:text-brand-600 hover:underline" href={`/admin/members/${member.id}${suffix}`}>
                          {member.full_name}
                        </Link>
                        {member.member_code ? <span className="ml-1 tabular-nums text-ink-muted">{member.member_code}</span> : null}
                        {member.phone ? <span className="ml-2 tabular-nums text-ink-muted">โทร {formatPhone(member.phone)}</span> : null}
                      </p>
                    ) : (
                      <p className="font-semibold text-ink">{row.full_name || "ไม่ได้ระบุชื่อ"}</p>
                    )}
                    <p className="text-ink-muted">
                      แจ้งด้วย <span className="break-all">{row.contact}</span> · {formatThaiDateTime(row.created_at)}
                    </p>
                    {row.status === "done" ? (
                      <p className="font-medium text-success">ตั้งรหัสผ่านชั่วคราวแล้ว {row.resolved_at ? formatThaiDateTime(row.resolved_at) : ""}</p>
                    ) : !member ? (
                      <p className="text-warning">
                        ไม่พบสมาชิกที่ใช้อีเมลหรือเบอร์นี้{" "}
                        <Link className="font-semibold underline underline-offset-2" href={searchHref}>
                          ค้นหาด้วยตัวเอง
                        </Link>
                      </p>
                    ) : !member.user_id ? (
                      <p className="text-warning">สมาชิกนี้ยังไม่มีบัญชีเข้าสู่ระบบ</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    {member?.user_id && canReset ? <PasswordResetControl compact disabled={false} memberId={member.id} source="admin.members.requests" /> : null}
                    {row.status === "pending" ? (
                      <form action={dismissPasswordRequest}>
                        <input name="requestId" type="hidden" value={row.id} />
                        <SubmitButton className={buttonClass("secondary", "sm")} pendingText="กำลังปิด...">
                          ปิดคำขอ
                        </SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
