import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Send } from "lucide-react";

import { requestStaffPasswordReset } from "@/app/actions/password";
import { AuthCard, authButtonClass, authInputClass } from "@/components/auth-card";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { fieldLabel } from "@/components/ui/styles";

export const metadata: Metadata = {
  title: "ลืมรหัสผ่าน",
};

const messages: Record<string, string> = {
  "contact-invalid": "กรอกอีเมล (เช่น name@example.com) หรือเบอร์มือถือ 10 หลักที่ใช้สมัคร",
  "email-invalid": "รูปแบบอีเมลไม่ถูกต้อง ตัวอย่าง name@example.com",
  "missing-config": "ยังเชื่อมต่อฐานข้อมูลไม่ได้ กรุณาติดต่อผู้ดูแลระบบ",
  "rate-limited": "ขอลิงก์บ่อยเกินไป กรุณารอประมาณ 1 นาทีแล้วลองใหม่",
  "request-sent": "ส่งคำขอถึงผู้ดูแลชมรมแล้ว ผู้ดูแลจะตั้งรหัสผ่านชั่วคราวให้และแจ้งกลับทางเบอร์โทรที่ให้ไว้กับชมรม เข้าสู่ระบบด้วยรหัสนั้นแล้วระบบจะให้ตั้งรหัสผ่านใหม่ทันที",
  sent: "ถ้าอีเมลนี้มีบัญชีอยู่ เราส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว ลิงก์ใช้ได้ครั้งเดียวและมีอายุจำกัด เปิดจากเครื่องและเบราว์เซอร์เดียวกับที่ขอ",
};

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const message = status ? messages[status] : null;

  return (
    // Staff reset forgotten passwords (the club has no mail server for e-mailed links yet).
    <AuthCard description="แจ้งผู้ดูแลชมรม ผู้ดูแลจะตั้งรหัสผ่านชั่วคราวให้ แล้วคุณตั้งรหัสใหม่เองเมื่อเข้าสู่ระบบ" title="ลืมรหัสผ่าน">
      {message ? (
        <StatusBanner className="mt-5" tone={status === "sent" || status === "request-sent" ? "success" : toneForStatus(status)}>
          {message}
        </StatusBanner>
      ) : null}
      {status === "request-sent" ? null : (
        <form action={requestStaffPasswordReset} className="mt-6 space-y-4">
          <label className="block">
            <span className={fieldLabel}>
              อีเมลหรือเบอร์มือถือที่ใช้สมัคร
              <span aria-hidden="true" className="text-danger">
                {" "}*
              </span>
            </span>
            <input
              autoComplete="username"
              className={authInputClass}
              data-required-message="กรุณากรอกอีเมลหรือเบอร์มือถือที่ใช้สมัคร"
              maxLength={120}
              name="contact"
              placeholder="name@example.com หรือ 0812345678"
              required
            />
          </label>
          <label className="block">
            <span className={fieldLabel}>ชื่อ-นามสกุล (ถ้ามี)</span>
            <input autoComplete="name" className={authInputClass} maxLength={120} name="fullName" placeholder="ช่วยให้ผู้ดูแลหาบัญชีได้เร็วขึ้น" />
          </label>
          <SubmitButton className={authButtonClass} pendingText="กำลังส่งคำขอ...">
            <Send className="size-4" aria-hidden="true" /> แจ้งผู้ดูแลชมรม
          </SubmitButton>
        </form>
      )}
      <p className="mt-5 text-sm text-ink-muted">ติดต่อผู้ดูแลชมรมโดยตรงก็ได้ ผู้ดูแลตั้งรหัสผ่านชั่วคราวให้จากหน้ารายชื่อสมาชิก</p>
      <Link className="mt-2 inline-flex h-10 items-center gap-2 text-sm font-semibold text-brand-600 hover:underline" href="/login">
        <ArrowLeft className="size-4" aria-hidden="true" /> กลับไปหน้าเข้าสู่ระบบ
      </Link>
    </AuthCard>
  );
}
