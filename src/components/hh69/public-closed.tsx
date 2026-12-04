import { CalendarX2, RefreshCw } from "lucide-react";
import Link from "next/link";

import { buttonClass, card } from "@/components/ui/styles";
import { HH69_PATH } from "@/lib/hh69/types";

import { Hh69PublicHeader } from "./public-header";

export type Hh69ClosedReason = "none" | "missing" | "closed" | "failed";

const copy: Record<Hh69ClosedReason, { body: string; title: string }> = {
  closed: { body: "โครงการนี้ปิดรับสมัครแล้ว", title: "ปิดรับสมัครแล้ว" },
  failed: { body: "โหลดข้อมูลการสมัครไม่สำเร็จ ลองโหลดหน้านี้ใหม่อีกครั้งในอีกสักครู่", title: "โหลดข้อมูลไม่สำเร็จ" },
  missing: { body: "ลิงก์นี้อาจพิมพ์ผิด หรือโครงการนี้ยังไม่เปิดให้สมัคร ตรวจลิงก์จากประกาศของชมรมอีกครั้ง", title: "ไม่พบหน้าสมัครนี้" },
  none: { body: "ตอนนี้ยังไม่มีโครงการที่เปิดรับสมัครเรียนกอล์ฟ ติดตามประกาศโครงการถัดไปจากชมรม", title: "ยังไม่เปิดรับสมัคร" },
};

/** Friendly page when there is no cohort to sign up for (or it closed), with the club's contact text. */
export function Hh69ClosedPage({
  cohortTitle,
  contactText,
  pageTitle,
  reason,
  reloadHref = HH69_PATH,
  showCurrentLink,
}: {
  cohortTitle?: string | null;
  contactText: string;
  pageTitle: string;
  reason: Hh69ClosedReason;
  /** Where "โหลดใหม่" goes: the same link. */
  reloadHref?: string;
  showCurrentLink: boolean;
}) {
  const { body, title } = copy[reason];
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Hh69PublicHeader cohortTitle={cohortTitle} pageTitle={pageTitle} />
      <main className="mx-auto w-full max-w-2xl px-4 py-6">
        <section className={card}>
          <CalendarX2 className="size-8 text-ink-subtle" aria-hidden="true" />
          <h2 className="mt-3 text-h2 font-semibold text-ink">{title}</h2>
          <p className="mt-1 text-base text-ink-muted">{body}</p>
          {contactText.trim() ? <p className="mt-4 whitespace-pre-line rounded-lg bg-canvas px-4 py-3 text-base text-ink">{contactText}</p> : null}
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            {reason === "failed" ? (
              <a className={buttonClass("primary", "lg")} href={reloadHref}>
                <RefreshCw className="size-4" aria-hidden="true" />
                โหลดใหม่
              </a>
            ) : null}
            {showCurrentLink ? (
              <Link className={buttonClass("secondary", "lg")} href={HH69_PATH}>
                ดูโครงการที่เปิดรับตอนนี้
              </Link>
            ) : null}
          </div>
        </section>
      </main>
    </div>
  );
}
