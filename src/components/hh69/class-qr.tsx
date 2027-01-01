import { ScanQrCode } from "lucide-react";

import { LessonsAdminDialog } from "@/components/lessons-admin-dialog";
import { QrCode } from "@/components/ui/qr-code";
import { buttonClass } from "@/components/ui/styles";
import { HH69_QR_LATE_MINUTES } from "@/lib/hh69/class-checkin";

/**
 * "แสดง QR ให้ผู้เรียนสแกน" in a project class's panel (instructor and staff). The QR is made only
 * while check-in is open, so the button shows only then.
 */
export function Hh69ClassQr({ title, url }: { title: string; url: string }) {
  return (
    <LessonsAdminDialog
      title="QR เช็กชื่อคาบนี้"
      trigger={
        <>
          <ScanQrCode aria-hidden="true" className="size-5" />
          แสดง QR ให้ผู้เรียนสแกน
        </>
      }
      triggerClassName={`${buttonClass("secondary", "md")} min-h-11 w-full`}
    >
      <div className="grid justify-items-center gap-3 text-center">
        <p className="text-base font-semibold text-ink">{title}</p>
        <QrCode className="max-w-full" label={`QR เช็กชื่อ ${title}`} size={280} value={url} />
        <ol className="grid gap-1 text-left text-sm text-ink">
          <li>1. ผู้เรียนสแกน QR ด้วยกล้องมือถือ</li>
          <li>2. เข้าสู่ระบบสมาชิก (ถ้ายังไม่ได้เข้า)</li>
          <li>3. เห็นคำว่า &quot;เช็กชื่อสำเร็จ&quot; = เรียบร้อย</li>
        </ol>
        <p className="text-sm text-ink-muted">
          สแกนหลังเริ่มคาบเกิน {HH69_QR_LATE_MINUTES} นาที บันทึกว่ามาสาย ใช้ได้ถึงเวลาเลิกคาบ ผู้เรียนที่ยังไม่เป็นสมาชิก ให้ผู้สอนกดเช็กชื่อให้
        </p>
      </div>
    </LessonsAdminDialog>
  );
}
