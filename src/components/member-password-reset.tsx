"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import { useActionState, useState } from "react";

import { type ResetPasswordState, resetMemberPassword } from "@/app/admin/members/password-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass, card } from "@/components/ui/styles";

/**
 * Sets a temporary password for one member and shows it once, with a copy button. The member
 * must pick a new one at their next sign-in. Used on the member detail page and in the
 * forgotten-password requests on the members page.
 */
export function PasswordResetControl({ compact = false, disabled, memberId, source }: { compact?: boolean; disabled: boolean; memberId: string; source: string }) {
  const [state, action] = useActionState<ResetPasswordState, FormData>(resetMemberPassword, { status: "idle" });
  const [copied, setCopied] = useState(false);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("คัดลอกรหัสผ่านชั่วคราว", value);
    }
  }

  if (state.status === "done") {
    return (
      <div className="grid gap-2">
        <p className="text-sm text-ink">
          รหัสผ่านชั่วคราว{state.email ? ` ของ ${state.email}` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="select-all rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-lg tracking-wider text-ink" data-testid="temporary-password">
            {state.temporaryPassword}
          </code>
          <button className={buttonClass("secondary", "sm")} onClick={() => void copy(state.temporaryPassword)} type="button">
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            <span aria-live="polite">{copied ? "คัดลอกแล้ว" : "คัดลอก"}</span>
          </button>
        </div>
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          แจ้งรหัสนี้ให้สมาชิกโดยตรง รหัสนี้แสดงครั้งเดียว เข้าสู่ระบบด้วยรหัสนี้แล้วระบบจะให้ตั้งรหัสผ่านใหม่ทันที
        </p>
      </div>
    );
  }

  return (
    <form action={action} className={compact ? "grid gap-2" : "grid gap-3"}>
      <input name="memberId" type="hidden" value={memberId} />
      <input name="source" type="hidden" value={source} />
      {compact ? null : (
        <p className="text-sm text-ink-muted">กรณีสมาชิกลืมรหัสผ่าน ตั้งรหัสผ่านชั่วคราวให้ แล้วสมาชิกจะต้องตั้งรหัสผ่านใหม่เองเมื่อเข้าสู่ระบบครั้งถัดไป</p>
      )}
      {state.status === "error" ? (
        <p className="text-sm font-medium text-danger" role="alert">
          {state.message}
        </p>
      ) : null}
      <ConfirmSubmitButton
        className={`${buttonClass(compact ? "primary" : "secondary", "sm")} w-full sm:w-fit`}
        confirmLabel="ตั้งรหัสผ่านชั่วคราว"
        disabled={disabled}
        message="รหัสผ่านเดิมของสมาชิกจะใช้ไม่ได้ทันที และสมาชิกต้องตั้งรหัสผ่านใหม่เมื่อเข้าสู่ระบบด้วยรหัสชั่วคราว"
        title="ตั้งรหัสผ่านชั่วคราวให้สมาชิก"
      >
        <KeyRound className="size-4" aria-hidden="true" />
        ตั้งรหัสผ่านชั่วคราว
      </ConfirmSubmitButton>
    </form>
  );
}

/** Member detail (club managers): the forgotten-password card. */
export function MemberPasswordReset({ disabled, hasLogin, memberId }: { disabled: boolean; hasLogin: boolean; memberId: string }) {
  return (
    <section aria-labelledby="member-password-title" className={`${card} scroll-mt-24`} id="member-password">
      <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="member-password-title">
        <KeyRound className="size-5 text-brand-600" aria-hidden="true" />
        รีเซ็ตรหัสผ่าน
      </h2>
      <div className="mt-2">
        {hasLogin ? (
          <PasswordResetControl disabled={disabled} memberId={memberId} source="admin.members.detail" />
        ) : (
          <p className="text-sm text-ink-muted">สมาชิกนี้ยังไม่มีบัญชีเข้าสู่ระบบ</p>
        )}
      </div>
    </section>
  );
}
