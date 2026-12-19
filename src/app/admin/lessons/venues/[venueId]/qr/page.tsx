import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, RefreshCw } from "lucide-react";

import { rotateLessonVenueCheckinToken } from "@/app/admin/lessons/calendar-actions";
import { CLUB_NAME, ClubCrest } from "@/components/brand";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsPrintButton } from "@/components/events-print-button";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { QrCode } from "@/components/ui/qr-code";
import { buttonClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { isUuid, lessonCheckInPath, lessonsAdminHref } from "@/lib/lessons/admin";
import { bangkokDate } from "@/lib/lessons/booking";
import { rpcErrorCode, rpcErrorMessage } from "@/lib/lessons/errors";
import { lessonSampleData } from "@/lib/lessons/sample-data";
import type { LessonVenue } from "@/lib/lessons/types";
import { classifyDbError, dbFailureMessages, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

// Printable check-in QR of a venue: stick it at the counter once. A member who scans it is checked
// in to the lesson they booked at this venue right now (check_in_lesson with a venue token picks the
// member's booking from 30 minutes before the start to the end).

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "QR เช็กชื่อประจำสถานที่",
};

type PageProps = {
  params: Promise<{ venueId: string }>;
  searchParams: Promise<{ bypass?: string; status?: string }>;
};

/** Print only the sheet: the admin menu and header stay on screen but not on paper. */
const printCss = `
@media print {
  @page { size: A4 portrait; margin: 14mm; }
  body * { visibility: hidden !important; }
  #qr-sheet, #qr-sheet * { visibility: visible !important; }
  #qr-sheet { position: absolute; inset: 0 auto auto 0; width: 100%; border: 0 !important; box-shadow: none !important; }
}`;

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  "qr-rotate-failed": "สร้าง QR ใหม่ไม่สำเร็จ",
  "qr-rotated": "สร้าง QR ใหม่แล้ว QR เดิมที่ติดไว้ใช้เช็กชื่อไม่ได้แล้ว พิมพ์แผ่นใหม่ไปติดแทน",
  "venue-not-found": "ไม่พบสถานที่นี้",
};

const venueColumns = "id, club_id, name, address, bay_count, capacity_per_bay, note, status, archived_at";

export default async function LessonVenueQrPage({ params, searchParams }: PageProps) {
  const [{ venueId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: `/admin/lessons/venues/${venueId}/qr`,
    requiredRole: "admin",
    searchParams: query,
  });
  await requireAdminArea("lessons", access);

  let venue: LessonVenue | null = null;
  let token: string | null = null;
  let tokenError: string | null = null;
  let outdated = false;

  if (access.isBypass) {
    const sample = lessonSampleData(bangkokDate());
    venue = sample.venues.find((item) => item.id === venueId) ?? sample.venues[0];
    token = "fedcba9876543210fedcba9876543210";
  } else if (access.clubId && isUuid(venueId)) {
    const supabase = await createClient();
    const { data, error } = await supabase.from("lesson_venues").select(venueColumns).eq("club_id", access.clubId).eq("id", venueId).is("archived_at", null).maybeSingle();
    if (error) {
      logDbError("admin.lessons.venue_qr venue", error);
      outdated = classifyDbError(error) === "schema-outdated";
    }
    venue = (data ?? null) as LessonVenue | null;
    if (venue) {
      const result = await supabase.rpc("lesson_checkin_token", { p_venue_id: venue.id });
      if (result.error) {
        logDbError("admin.lessons.venue_qr token", result.error);
        outdated = classifyDbError(result.error) === "schema-outdated";
        tokenError = outdated ? null : rpcErrorCode(result.error.message) ? rpcErrorMessage(result.error.message) : "สร้าง QR ไม่สำเร็จ ลองโหลดหน้าใหม่";
      } else {
        token = typeof result.data === "string" ? result.data : null;
      }
    }
  }

  if (!venue && !outdated) {
    notFound();
  }

  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  const checkInUrl = token ? `${origin}${lessonCheckInPath(token)}` : null;
  const backHref = lessonsAdminHref({ bypass: access.isBypass, hash: venue ? `venue-${venue.id}` : "venues", tab: "coaches" });
  const statusMessage = query.status ? (statusMessages[query.status] ?? (query.status.startsWith("rpc:") ? rpcErrorMessage(query.status.slice(4)) : null)) : null;

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <style>{printCss}</style>
      <div className="mx-auto w-full max-w-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link className={buttonClass("secondary", "sm")} href={backHref}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            กลับไปที่สถานที่
          </Link>
          {checkInUrl ? <EventsPrintButton label="พิมพ์ QR" /> : null}
        </div>

        {statusMessage ? (
          <StatusBanner className="mt-4" floating tone={toneForStatus(query.status)}>
            {statusMessage}
          </StatusBanner>
        ) : null}
        <LoadErrorBanner className="mt-4" error={outdated ? { labels: ["QR เช็กชื่อประจำสถานที่"], outdated: true } : null} />
        {tokenError ? (
          <StatusBanner className="mt-4" tone="error">
            {tokenError}
          </StatusBanner>
        ) : null}
        {access.isBypass ? (
          <StatusBanner className="mt-4" tone="warning">
            โหมดทดลอง: QR ตัวอย่าง ใช้เช็กชื่อจริงไม่ได้
          </StatusBanner>
        ) : null}

        {venue ? (
          <section className="mt-5 rounded-xl border border-line bg-white p-6 text-center shadow-card sm:p-10" id="qr-sheet">
            <div className="flex items-center justify-center gap-3">
              <ClubCrest size={48} />
              <p className="text-left text-sm font-semibold text-ink-muted">{CLUB_NAME}</p>
            </div>
            <h1 className="mt-6 text-display font-semibold text-brand-600">เช็กชื่อเข้าเรียน</h1>
            <p className="mt-2 flex items-center justify-center gap-2 text-h2 font-semibold text-ink">
              <MapPin className="size-6 shrink-0 text-ink-subtle" aria-hidden="true" />
              {venue.name}
            </p>
            {venue.address ? <p className="mt-1 text-base text-ink-muted">{venue.address}</p> : null}
            {checkInUrl ? (
              <div className="mt-6 flex justify-center">
                <QrCode label={`QR เช็กชื่อ ${venue.name}`} size={320} value={checkInUrl} />
              </div>
            ) : (
              <p className="mt-6 rounded-lg bg-canvas px-4 py-10 text-sm text-ink-muted">ยังสร้าง QR ไม่ได้</p>
            )}
            <ol className="mx-auto mt-6 grid max-w-md gap-1.5 text-left text-base text-ink">
              <li>1. มาถึงแล้วสแกน QR ด้วยกล้องมือถือ</li>
              <li>2. เข้าสู่ระบบสมาชิก (ถ้ายังไม่ได้เข้า)</li>
              <li>3. เห็นชื่อรอบเรียนของคุณขึ้นว่าเข้าเรียนแล้ว = เรียบร้อย</li>
            </ol>
            <p className="mt-4 text-sm text-ink-muted">
              ใช้ได้กับทุกรอบที่สถานที่นี้ เช็กชื่อได้ตั้งแต่ 30 นาทีก่อนเริ่มเรียนจนถึงเวลาเลิกเรียน เฉพาะคนที่จองรอบนั้นไว้
            </p>
          </section>
        ) : null}

        {venue && token && !access.isBypass ? (
          <form action={rotateLessonVenueCheckinToken} className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-4 shadow-card print:hidden">
            <input name="venueId" type="hidden" value={venue.id} />
            <input name="returnTo" type="hidden" value={`/admin/lessons/venues/${venue.id}/qr`} />
            <p className="min-w-0 flex-1 text-sm text-ink-muted">มีคนถ่ายรูป QR ไปเช็กชื่อจากที่อื่น? สร้างใหม่ได้ QR เดิมจะใช้ไม่ได้ทันที</p>
            <ConfirmSubmitButton className={buttonClass("secondary", "sm")} confirmLabel="สร้าง QR ใหม่" message="QR เดิมที่ติดไว้ที่สถานที่จะใช้เช็กชื่อไม่ได้อีก ต้องพิมพ์แผ่นใหม่ไปติดแทน" tone="primary">
              <RefreshCw className="size-4" aria-hidden="true" />
              สร้าง QR ใหม่
            </ConfirmSubmitButton>
          </form>
        ) : null}
      </div>
    </main>
  );
}
