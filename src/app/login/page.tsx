import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound, Mail, ShieldCheck, UserPlus } from "lucide-react";

import {
  resendSignupConfirmation,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
} from "@/app/actions/auth";
import { CLUB_NAME, ClubCrest, PeaLogo } from "@/components/brand";
import { EnvBadge } from "@/components/env-badge";
import { PasswordInput } from "@/components/password-input";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { resolvePostLoginPath } from "@/lib/auth/post-login";
import { getSessionUser } from "@/lib/auth/session";
import {
  hasSupabasePublicConfig,
  isGoogleAuthEnabled,
} from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "เข้าสู่ระบบ" };

type LoginPageProps = {
  searchParams: Promise<{
    confirm?: string;
    error?: string;
    mode?: string;
    next?: string;
    resend?: string;
    sent?: string;
    signedOut?: string;
    reset?: string;
  }>;
};

const errorMessages: Record<string, string> = {
  "invalid-email": "รูปแบบอีเมลไม่ถูกต้อง",
  "invalid-credentials": "อีเมลหรือรหัสผ่านไม่ถูกต้อง",
  "email-in-use": "อีเมลนี้มีบัญชีแล้ว กรุณาเข้าสู่ระบบ หรือกด “ลืมรหัสผ่าน?” ถ้าจำรหัสผ่านไม่ได้",
  "email-not-confirmed": "อีเมลนี้ยังไม่ได้ยืนยัน กรุณาเปิดลิงก์ยืนยันในอีเมลที่ได้รับตอนสมัครก่อนเข้าสู่ระบบ หรือขอลิงก์ใหม่ด้านล่าง",
  "rate-limited": "ส่งคำขอบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่",
  "password-mismatch": "รหัสผ่านทั้งสองช่องไม่ตรงกัน",
  "signup-failed": "สร้างบัญชีไม่สำเร็จ ลองอีกครั้ง",
  "weak-password": "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร",
  "confirm-failed": "ยืนยันการเข้าสู่ระบบไม่สำเร็จ หรือลิงก์หมดอายุแล้ว",
  "google-failed": "เข้าสู่ระบบด้วย Google ไม่สำเร็จ",
  "missing-config": "ยังเชื่อมต่อฐานข้อมูลไม่ได้ กรุณาติดต่อผู้ดูแลชมรม",
  "reset-link-invalid": "ลิงก์ตั้งรหัสผ่านใหม่ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอลิงก์ใหม่",
};

const confirmMessages: Record<string, { text: string; tone: "info" | "success" }> = {
  sent: {
    text: "สร้างบัญชีแล้ว เราส่งลิงก์ยืนยันไปที่อีเมลที่สมัคร กรุณาเปิดลิงก์นั้นก่อนเข้าสู่ระบบ ถ้าไม่พบให้ดูในโฟลเดอร์สแปม",
    tone: "info",
  },
  resent: {
    text: "ถ้าอีเมลนี้สมัครไว้และยังไม่ได้ยืนยัน เราส่งลิงก์ยืนยันใหม่ไปแล้ว กรุณาเปิดลิงก์ในอีเมลล่าสุด",
    tone: "info",
  },
  done: {
    text: "ยืนยันอีเมลแล้ว กรุณาเข้าสู่ระบบด้วยอีเมลและรหัสผ่านที่สมัครไว้",
    tone: "success",
  },
};

/** Statuses after which a member may still be waiting for a confirmation e-mail. */
const resendErrors = new Set(["email-not-confirmed", "confirm-failed"]);

const inputClass = fieldInputClass("lg");

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = params.next?.startsWith("/") && !params.next.startsWith("//")
    ? params.next
    : "/auth/complete";
  const isSignup = params.mode === "signup";
  const hasAuthConfig = hasSupabasePublicConfig();
  const googleEnabled = isGoogleAuthEnabled();
  const errorMessage = params.error ? errorMessages[params.error] : null;
  const confirmMessage = params.confirm ? confirmMessages[params.confirm] : null;
  const showResend =
    !isSignup &&
    hasAuthConfig &&
    (params.confirm === "sent" || params.confirm === "resent" || Boolean(params.resend) || resendErrors.has(params.error ?? ""));

  // Someone who is already signed in goes straight to their page instead of seeing the form again.
  if (hasAuthConfig && !params.error && !params.signedOut) {
    const user = await getSessionUser();
    if (user) {
      const explicit = next !== "/auth/complete" && !next.startsWith("/login");
      redirect(explicit ? next : await resolvePostLoginPath(await createClient(), user.id));
    }
  }

  return (
    <main className="grid min-h-screen bg-white text-ink lg:grid-cols-[1fr_1fr]">
      <aside className="relative hidden min-h-screen flex-col justify-between bg-brand-600 p-12 text-white lg:flex xl:p-16">
        <div />
        <div className="flex flex-col items-center text-center">
          <div className="flex size-[min(26rem,36vw)] items-center justify-center rounded-full bg-white shadow-[0_24px_60px_rgba(0,0,0,0.25)]">
            <ClubCrest className="size-[78%]" priority size={420} />
          </div>
          <h2 className="mt-10 text-[2rem] font-semibold leading-[2.5rem]">{CLUB_NAME}</h2>
        </div>
        <div className="flex items-center gap-3 text-sm text-white/80">
          <span className="flex h-11 items-center rounded-lg bg-white px-3">
            <PeaLogo height={28} />
          </span>
          การไฟฟ้าส่วนภูมิภาค
        </div>
      </aside>

      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-8 sm:px-8 lg:bg-white">
        <section className="w-full max-w-md">
          {/* The brand panel is hidden on phones, so the crest and name sit above the form there. */}
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <ClubCrest priority size={64} />
            <p className="text-base font-semibold leading-6 text-brand-600">{CLUB_NAME}</p>
          </div>

          <EnvBadge className="mb-3" />
          <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">
            {isSignup ? "สมัครสมาชิก" : "เข้าสู่ระบบ"}
          </h1>
          <p className="mt-1 text-ink-subtle">
            {isSignup ? "สร้างบัญชีด้วยอีเมล แล้วกรอกรหัสพนักงานเพื่อยืนยันตัวตน" : "ใช้อีเมลและรหัสผ่านที่สมัครไว้"}
          </p>

          <div className="mt-6 grid grid-cols-2 rounded-lg border border-line bg-white p-1 text-sm font-semibold">
            <Link
              aria-current={!isSignup ? "page" : undefined}
              className={`flex h-11 items-center justify-center rounded-md ${!isSignup ? "bg-brand-600 text-white" : "text-brand-600 hover:bg-brand-50"}`}
              href={`/login?mode=signin&next=${encodeURIComponent(next)}`}
            >
              เข้าสู่ระบบ
            </Link>
            <Link
              aria-current={isSignup ? "page" : undefined}
              className={`flex h-11 items-center justify-center rounded-md ${isSignup ? "bg-brand-600 text-white" : "text-brand-600 hover:bg-brand-50"}`}
              href={`/login?mode=signup&next=${encodeURIComponent(next)}`}
            >
              สมัครสมาชิก
            </Link>
          </div>

          {confirmMessage ? <StatusBanner className="mt-5" tone={confirmMessage.tone}>{confirmMessage.text}</StatusBanner> : null}
          {params.signedOut ? <StatusBanner className="mt-5" tone="info">ออกจากระบบแล้ว</StatusBanner> : null}
          {params.reset ? <StatusBanner className="mt-5" tone="success">ตั้งรหัสผ่านใหม่แล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่</StatusBanner> : null}
          {errorMessage ? <StatusBanner className="mt-5" tone="error">{errorMessage}</StatusBanner> : null}

          {!hasAuthConfig ? (
            <StatusBanner className="mt-5" tone="warning">ยังเข้าสู่ระบบไม่ได้ กรุณาติดต่อผู้ดูแลชมรม</StatusBanner>
          ) : null}

          {isSignup ? (
            <>
              <div className="mt-6 flex items-start gap-3 rounded-lg border border-line bg-white p-4">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden="true" />
                <p className="text-sm text-ink-muted">ระบบจะอนุมัติการเป็นสมาชิกเมื่อเจ้าหน้าที่ได้ดำเนินการตรวจสอบข้อมูลของสมาชิกแล้วเท่านั้น</p>
              </div>
              <form action={signUpWithPassword} className="mt-5 space-y-4">
                <label className="block">
                  <span className={fieldLabel}>อีเมล</span>
                  <input autoComplete="email" className={inputClass} name="email" placeholder="name@example.com" required type="email" />
                </label>
                <div>
                  <label className={fieldLabel} htmlFor="signup-password">รหัสผ่าน</label>
                  <PasswordInput autoComplete="new-password" className={inputClass} describedBy="signup-password-hint" id="signup-password" name="password" />
                  <span className={fieldHint} id="signup-password-hint">อย่างน้อย 8 ตัวอักษร</span>
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="signup-confirm-password">ยืนยันรหัสผ่าน</label>
                  <PasswordInput autoComplete="new-password" className={inputClass} id="signup-confirm-password" name="confirmPassword" />
                </div>
                <SubmitButton className={`${buttonClass("primary", "lg")} w-full`} disabled={!hasAuthConfig} pendingText="กำลังสร้างบัญชี...">
                  <UserPlus className="size-4" aria-hidden="true" /> สมัครสมาชิก
                </SubmitButton>
              </form>
            </>
          ) : (
            <form action={signInWithPassword} className="mt-6 space-y-4">
              <input name="next" type="hidden" value={next} />
              <label className="block">
                <span className={fieldLabel}>อีเมล</span>
                <input autoComplete="username" className={inputClass} data-required-message="กรุณากรอกอีเมลที่ใช้สมัคร" name="email" placeholder="name@example.com" required type="email" />
              </label>
              <div>
                <div className="flex items-center justify-between gap-3">
                  <label className={fieldLabel} htmlFor="signin-password">รหัสผ่าน</label>
                  <Link className="-my-2 inline-flex min-h-11 items-center text-sm font-medium text-brand-600 hover:underline" href="/forgot-password">ลืมรหัสผ่าน?</Link>
                </div>
                <PasswordInput autoComplete="current-password" className={inputClass} id="signin-password" name="password" />
              </div>
              <SubmitButton className={`${buttonClass("primary", "lg")} w-full`} disabled={!hasAuthConfig} pendingText="กำลังเข้าสู่ระบบ...">
                <KeyRound className="size-4" aria-hidden="true" /> เข้าสู่ระบบ
              </SubmitButton>
            </form>
          )}

          {showResend ? (
            <form action={resendSignupConfirmation} className="mt-6 space-y-3 rounded-lg border border-line bg-white p-4">
              <div>
                <p className="text-sm font-semibold text-ink">ไม่ได้รับอีเมลยืนยัน?</p>
                <p className="mt-1 text-sm text-ink-muted">ตรวจโฟลเดอร์สแปมก่อน ถ้ายังไม่พบ กรอกอีเมลที่ใช้สมัครเพื่อขอลิงก์ใหม่</p>
              </div>
              <label className="block">
                <span className={fieldLabel}>อีเมลที่ใช้สมัคร</span>
                <input autoComplete="email" className={inputClass} data-required-message="กรุณากรอกอีเมลที่ใช้สมัคร" name="email" placeholder="name@example.com" required type="email" />
              </label>
              <SubmitButton className={`${buttonClass("secondary", "lg")} w-full`} pendingText="กำลังส่งลิงก์...">
                <Mail className="size-4" aria-hidden="true" /> ส่งลิงก์ยืนยันอีกครั้ง
              </SubmitButton>
            </form>
          ) : null}

          {googleEnabled ? (
            <form action={signInWithGoogle} className="mt-3">
              <input name="next" type="hidden" value={next} />
              <button className={`${buttonClass("secondary", "lg")} w-full`} type="submit">เข้าสู่ระบบด้วย Google</button>
            </form>
          ) : null}

          <div className="mt-10 flex items-center gap-2 text-xs text-ink-subtle lg:hidden">
            <PeaLogo height={20} />
            การไฟฟ้าส่วนภูมิภาค
          </div>
        </section>
      </div>
    </main>
  );
}
