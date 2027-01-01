import { ChevronDown } from "lucide-react";
import Link from "next/link";

import { ImageCaptureInput } from "@/components/image-capture-input";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { isOcrConfigured } from "@/lib/ocr/claude";

import { uploadScorecard } from "./actions";

export type OcrJob = { created_at: string; id: string; status: string; thumb: string | null };

const statusLabels: Record<string, string> = {
  confirmed: "บันทึกแล้ว",
  discarded: "ยกเลิก",
  failed: "อ่านไม่สำเร็จ",
  needs_review: "รอตรวจ",
  processing: "กำลังอ่าน",
};

/** Paper cards read from a photo. Folded where the groups type themselves and no photo waits. */
export function OcrSection({ eventId, jobs, open }: { eventId: string; jobs: OcrJob[]; open: boolean }) {
  const waiting = jobs.filter((job) => job.status === "needs_review").length;
  const UploadIcon = appIcons.upload;
  return (
    <details className={`${card} group/ocr mt-6 scroll-mt-20`} id="ocr" open={open || waiting > 0}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 sm:min-h-0 [&::-webkit-details-marker]:hidden">
        <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
          <UploadIcon className="size-5 text-ink-subtle" aria-hidden="true" /> สแกนสกอร์การ์ด
        </h2>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand-600">
          {waiting ? `รอตรวจ ${waiting} ภาพ` : "ถ่ายภาพการ์ดกระดาษ"}
          <ChevronDown className="size-4 transition group-open/ocr:rotate-180" aria-hidden="true" />
        </span>
      </summary>
      <p className="mt-1 text-sm text-ink-muted">
        ถ่ายภาพสกอร์การ์ดทั้งใบ แล้วตรวจตัวเลขเทียบกับภาพก่อนบันทึก อ่านได้ทั้งแบบนับสโตรกและแบบเทียบพาร์ (+1, E, /, B, DB, X) ภาพทุกใบเก็บเป็นประวัติ
      </p>
      {isOcrConfigured() ? null : (
        <StatusBanner className="mt-3" tone="warning">
          ยังไม่ได้ตั้งค่าการอ่านการ์ดอัตโนมัติ (ANTHROPIC_API_KEY) อัปโหลดภาพได้ตามปกติ แล้วกรอกสกอร์เทียบกับภาพ
        </StatusBanner>
      )}
      <form action={uploadScorecard} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <input name="eventId" type="hidden" value={eventId} />
        <div className="min-w-0 flex-1">
          <ImageCaptureInput hint="ถ่ายทั้งใบให้เห็นทุกช่อง ย่อขนาดบนเครื่องก่อนส่ง" label="ภาพสกอร์การ์ด" name="photo" preset="scorecard" required />
        </div>
        <SubmitButton className={buttonClass("primary")} pendingText="กำลังอ่านการ์ด... (อาจใช้เวลาสักครู่)">
          <UploadIcon className="size-4" aria-hidden="true" /> อัปโหลดและอ่าน
        </SubmitButton>
      </form>
      {jobs.length ? (
        <>
          <h3 className="mt-5 text-sm font-medium text-ink-muted">การ์ดที่สแกนล่าสุด</h3>
          <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link
                  className="block overflow-hidden rounded-lg border border-line bg-white transition hover:border-brand-600"
                  href={`/admin/events/${eventId}/scoring/ocr/${job.id}`}
                >
                  {job.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage
                    <img alt="สกอร์การ์ด" className="aspect-[4/3] w-full object-cover" loading="lazy" src={job.thumb} />
                  ) : (
                    <div className="aspect-[4/3] bg-canvas" />
                  )}
                  <div className="grid gap-1 px-2 py-2">
                    <StatusBadge className="w-fit" kind="ocr" status={job.status}>{statusLabels[job.status] ?? job.status}</StatusBadge>
                    <p className="text-xs text-ink-subtle">{formatThaiDateTime(job.created_at)}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </details>
  );
}
