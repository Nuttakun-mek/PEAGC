import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { CLUB_NAME, ClubCrest } from "@/components/brand";
import { PRIVACY_POLICY_DATE, PrivacyNoticeSections } from "@/components/privacy-notice";
import { formatThaiDate } from "@/lib/display";

export const metadata: Metadata = {
  description: `${CLUB_NAME} เก็บข้อมูลอะไร ใช้ทำอะไร เก็บนานเท่าไร และสิทธิ์ของสมาชิก`,
  title: "ประกาศความเป็นส่วนตัว",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-canvas px-4 py-8 text-ink sm:py-12">
      <article className="mx-auto w-full max-w-3xl rounded-2xl border border-line bg-white p-5 shadow-card sm:p-8">
        <Link className="inline-flex h-10 items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline" href="/member">
          <ArrowLeft className="size-4" aria-hidden="true" />
          หน้าสมาชิก
        </Link>
        <div className="mt-4 flex items-center gap-3">
          <ClubCrest size={48} />
          <span className="text-sm font-semibold leading-5 text-brand-600">{CLUB_NAME}</span>
        </div>
        <h1 className="mt-6 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600 sm:text-display">ประกาศความเป็นส่วนตัว</h1>
        <p className="mt-2 text-sm text-ink-subtle">ฉบับวันที่ {formatThaiDate(PRIVACY_POLICY_DATE)}</p>

        <div className="mt-6">
          <PrivacyNoticeSections />
        </div>
      </article>
    </main>
  );
}
