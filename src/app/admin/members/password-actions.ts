"use server";

import { recordAudit } from "@/lib/audit";
import { MUST_CHANGE_PASSWORD_KEY, temporaryPassword } from "@/lib/auth/must-change";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/** Setting someone's password is limited to the club's managers. */
const managerRoles = ["platform_owner", "club_admin"];

/** Temporary passwords one manager may issue per hour (counted from the audit log). */
const RESETS_PER_WINDOW = 10;
const RESET_WINDOW_MS = 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResetPasswordState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { email: string | null; status: "done"; temporaryPassword: string };

/**
 * Forgotten password, handled by staff: sets a temporary password and flags the account so the
 * member must choose a new one at their next sign-in. The temporary password is returned to the
 * manager's screen only (never put in a URL or the audit log).
 */
export async function resetMemberPassword(_previous: ResetPasswordState, formData: FormData): Promise<ResetPasswordState> {
  const memberId = String(formData.get("memberId") ?? "").trim();
  if (!UUID.test(memberId)) return { message: "ไม่พบสมาชิกนี้", status: "error" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { message: "กรุณาเข้าสู่ระบบอีกครั้ง", status: "error" };

  const { data: role } = await supabase.from("user_roles").select("club_id").eq("user_id", user.id).in("role_key", managerRoles).limit(1).maybeSingle();
  if (!role) return { message: "เฉพาะผู้ดูแลชมรมเท่านั้นที่ตั้งรหัสผ่านให้สมาชิกได้", status: "error" };

  const { data: member } = await supabase
    .from("members")
    .select("id, user_id, email, full_name")
    .eq("club_id", role.club_id)
    .eq("id", memberId)
    .maybeSingle();
  if (!member) return { message: "ไม่พบสมาชิกนี้", status: "error" };
  if (!member.user_id) return { message: "สมาชิกนี้ยังไม่มีบัญชีเข้าสู่ระบบ", status: "error" };
  if (member.user_id === user.id) return { message: "เปลี่ยนรหัสผ่านของตนเองได้ที่หน้าเปลี่ยนรหัสผ่าน", status: "error" };

  // A stolen staff session should not be able to take over many accounts quickly.
  const since = new Date(Date.now() - RESET_WINDOW_MS).toISOString();
  const { count, error: countError } = await createAdminClient()
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("actor_user_id", user.id)
    .eq("action", "member.password_reset_by_admin")
    .gte("created_at", since);
  if (countError) logDbError("members.reset_password_rate", countError);
  if ((count ?? 0) >= RESETS_PER_WINDOW) {
    return { message: `ตั้งรหัสผ่านชั่วคราวได้ไม่เกิน ${RESETS_PER_WINDOW} ครั้งต่อชั่วโมง กรุณาลองใหม่ภายหลัง`, status: "error" };
  }

  const password = temporaryPassword();
  const { error } = await createAdminClient().auth.admin.updateUserById(member.user_id as string, {
    app_metadata: { [MUST_CHANGE_PASSWORD_KEY]: true },
    password,
  });
  if (error) {
    logDbError("members.reset_password", { code: error.code, message: error.message });
    return { message: "ตั้งรหัสผ่านชั่วคราวไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", status: "error" };
  }

  await recordAudit(supabase, {
    action: "member.password_reset_by_admin",
    actorUserId: user.id,
    after: { must_change_password: true },
    clubId: role.club_id as string,
    entityId: member.id as string,
    entityType: "members",
    metadata: { method: "temporary_password", source: "admin.members.detail" },
  });

  return { email: (member.email as string | null) ?? null, status: "done", temporaryPassword: password };
}
