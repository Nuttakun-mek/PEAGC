import { ChevronDown, ExternalLink, QrCode as QrIcon } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";

import { setEventStatus } from "@/app/admin/events/actions";
import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import { SubmitButton } from "@/components/submit-button";
import { QrCode } from "@/components/ui/qr-code";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { entryModeLabels, usesEntryForm } from "@/lib/entries/labels";
import { bangkokDate, entryWindow } from "@/lib/entries/state";
import type { AdminEvent } from "@/lib/events/admin-event";
import { appIcons } from "@/lib/icons";

/** Where the sign-up stands, in one sentence. */
function signupSentence(event: AdminEvent, window: ReturnType<typeof entryWindow>, now: Date) {
  if (event.status === "draft") return "ยังไม่เปิดรับสมัคร ลิงก์ใช้ได้เมื่อเปิดแล้ว";
  if (window === "not_yet") return `จะเปิดรับสมัคร ${formatThaiDateTime(event.entryOpenAt)}`;
  if (window === "open") return event.entryCloseAt ? `กำลังรับสมัคร ปิดเอง ${formatThaiDateTime(event.entryCloseAt)}` : "กำลังรับสมัคร ยังไม่ได้ตั้งเวลาปิด";
  if (event.status === "open" && event.entryCloseAt && new Date(event.entryCloseAt) <= now) return `ปิดรับสมัครแล้วตั้งแต่ ${formatThaiDateTime(event.entryCloseAt)}`;
  return "ปิดรับสมัครแล้ว";
}

/** The sign-up of one event: address, copy, QR for a poster, and open or close now. */
export async function EventsEntrySignup({ canEdit, event, now, origin }: { canEdit: boolean; event: AdminEvent; now: Date; origin: string }) {
  const form = usesEntryForm(event.entryMode);
  // One-press events have no opening and closing time of their own.
  const timed = form ? event : { ...event, entryCloseAt: null, entryOpenAt: null };
  const window = entryWindow(timed, now);
  const settings = `/admin/events?edit=${event.id}#setup-entry`;
  const path = !form ? `/events/${event.id}` : event.entrySlug ? `/apply/${event.entrySlug}` : null;
  const running = ["draft", "open", "closed"].includes(event.status) && !event.archivedAt && event.eventDate >= bangkokDate(now);
  const picture = path ? await QRCode.toDataURL(`${origin}${path}`, { errorCorrectionLevel: "M", margin: 2, width: 1024 }) : null;
  const DownloadIcon = appIcons.download;

  return (
    <section className={`${card} mt-6 scroll-mt-20`} id="signup">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-h2 font-semibold text-ink">การรับสมัคร</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {signupSentence(timed, window, now)} · {entryModeLabels[event.entryMode]}
          </p>
        </div>
        {canEdit && running ? (
          <form action={setEventStatus}>
            <input name="eventId" type="hidden" value={event.id} />
            <input name="status" type="hidden" value={window === "open" ? "closed" : "open"} />
            <input name="openNow" type="hidden" value="on" />
            <SubmitButton className={buttonClass("secondary", "md")}>{window === "open" ? "ปิดรับสมัคร" : "เปิดรับสมัครตอนนี้"}</SubmitButton>
          </form>
        ) : null}
      </div>

      {path && picture ? (
        <>
          <p className="mt-4 break-all rounded-lg bg-canvas px-3 py-2.5 font-medium text-ink" data-signup-address>
            {origin.replace(/^https?:\/\//, "")}
            {path}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <EventsCopyLinkButton label={form ? "คัดลอกลิงก์รับสมัคร" : "คัดลอกลิงก์กิจกรรม"} path={path} title={event.name} />
            <a className={buttonClass("ghost", "md")} href={path} rel="noreferrer" target="_blank">
              <ExternalLink aria-hidden="true" className="size-4" />
              เปิดดูแบบผู้สมัคร
            </a>
            {canEdit ? <Link className={buttonClass("ghost", "md")} href={settings}>แก้เวลาหรือประกาศ</Link> : null}
          </div>
          <details className="group/qr mt-3 border-t border-line pt-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-brand-600 [&::-webkit-details-marker]:hidden">
              <QrIcon aria-hidden="true" className="size-4" />
              QR สำหรับโปสเตอร์หรือกลุ่มแชต
              <ChevronDown aria-hidden="true" className="size-4 transition group-open/qr:rotate-180" />
            </summary>
            <div className="flex flex-wrap items-center gap-4 pb-1 pt-2">
              <QrCode label={`QR ${form ? "รับสมัคร" : "กิจกรรม"} ${event.name}`} size={180} value={`${origin}${path}`} />
              <a className={buttonClass("secondary", "md")} download={`qr-${event.entrySlug ?? "event"}.png`} href={picture}>
                <DownloadIcon aria-hidden="true" className="size-4" />
                บันทึกรูป QR
              </a>
            </div>
          </details>
        </>
      ) : (
        <p className="mt-4 text-sm text-ink-muted">
          ยังไม่ได้ตั้งชื่อลิงก์ จึงยังเปิดรับสมัครไม่ได้{" "}
          {canEdit ? <Link className="font-semibold text-brand-600 underline underline-offset-4" href={settings}>ตั้งชื่อลิงก์</Link> : null}
        </p>
      )}
    </section>
  );
}
