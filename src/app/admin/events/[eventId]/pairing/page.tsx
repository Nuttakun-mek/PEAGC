import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";

import { EventsAdminHeader } from "@/components/events-admin-header";
import { EventsPairingBoard } from "@/components/events-pairing-board";
import { type BannerTone, LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { buttonClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { eventOperationRoles } from "@/lib/auth/staff";
import { usesEntryForm } from "@/lib/entries/labels";
import { loadPairingBoard } from "@/lib/events/pairing-board-load";
import { drawProblems } from "@/lib/events/pairing-draw";
import { PUBLIC_EVENT_STATUSES } from "@/lib/events/public";
import { appIcons } from "@/lib/icons";
import { dbFailureMessages } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; status?: string; told?: string }>;
};

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  ...drawProblems,
  "group-added": "เพิ่มก๊วนแล้ว แก้เวลาและหลุมได้ที่ปุ่มดินสอของก๊วน",
  "group-delete-failed": "ลบก๊วนไม่สำเร็จ ลองอีกครั้ง",
  "group-deleted": "ลบก๊วนแล้ว ผู้เล่นในก๊วนกลับไปอยู่ในช่อง “ยังไม่มีก๊วน”",
  "group-not-found": "ไม่พบก๊วนนี้ อาจถูกลบไปแล้ว หน้านี้แสดงผังล่าสุด",
  "group-updated": "บันทึกข้อมูลก๊วนแล้ว",
  "groups-drawn": "จัดก๊วนแล้ว ตรวจผังด้านล่างและลากปรับได้ เสร็จแล้วกดประกาศก๊วน",
  "groups-drawn-partial": "จัดก๊วนแล้ว แต่บางคนยังไม่มีก๊วน เพราะมีการเปลี่ยนแปลงระหว่างจัด ลากลงเอง หรือกดจัดอีกครั้ง",
  "groups-failed": "จัดก๊วนไม่สำเร็จ ลองอีกครั้ง",
  "pairing-hidden": "ซ่อนหน้าก๊วนแล้ว จนกว่าจะประกาศอีกครั้ง",
  "publish-failed": "ประกาศก๊วนไม่สำเร็จ ลองอีกครั้ง",
};

/** Only where the words of the key would give another colour (toneForStatus). */
const statusTones: Record<string, BannerTone> = {
  "group-added": "success",
  "groups-drawn": "success",
  "no-flight-ranges": "error",
  "pairing-hidden": "success",
  "pairing-published": "success",
};

function statusText(status: string, told: number) {
  if (status !== "pairing-published") return statusMessages[status];
  return told > 0 ? `ประกาศก๊วนแล้ว แจ้งเตือนสมาชิก ${told} คน` : "ประกาศก๊วนแล้ว ไม่มีสมาชิกที่ก๊วนหรือเวลาเปลี่ยน จึงไม่ได้ส่งแจ้งเตือน";
}

export default async function EventPairingPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: `/admin/events/${eventId}/pairing`,
    requiredRole: "admin",
    searchParams: query,
  });
  await requireAdminArea("events", access);

  if (access.isBypass || !access.clubId) {
    return (
      <main className="px-4 py-6 sm:px-6">
        <section className="mx-auto max-w-3xl">
          <StatusBanner tone="warning">หน้าจัดก๊วนต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลจริง</StatusBanner>
          <Link className={`${buttonClass("secondary")} mt-4 w-fit`} href="/admin/events?bypass=admin">
            <ArrowLeft aria-hidden="true" className="size-4" />
            กลับไปกิจกรรมออกรอบ
          </Link>
        </section>
      </main>
    );
  }

  const [board, roleKeys] = await Promise.all([loadPairingBoard(await createClient(), access.clubId, eventId), getSessionRoleKeys(access.clubId)]);
  if (!board) notFound();
  const { event, groups, loadId, players, ranges } = board;
  const message = query.status ? statusText(query.status, Number(query.told)) : null;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-7xl">
        <EventsAdminHeader
          actions={
            groups.length ? (
              <>
                <Link className={buttonClass("secondary")} href={`/admin/events/${event.id}/tee-sheet`}>
                  <Printer aria-hidden="true" className="size-4" />
                  พิมพ์ใบออกตัว
                </Link>
                <a className={buttonClass("secondary")} href={`/admin/events/${event.id}/export?type=pairing`}>
                  <appIcons.download aria-hidden="true" className="size-4" />
                  ใบจัดก๊วน (CSV)
                </a>
              </>
            ) : null
          }
          active="pairing"
          event={event}
        />
        {message ? (
          <StatusBanner floating tone={statusTones[query.status!] ?? toneForStatus(query.status)}>
            {message}
          </StatusBanner>
        ) : null}

        {board.error ? (
          // An empty-looking board must not invite anybody to draw it again.
          <LoadErrorBanner error={board.error} />
        ) : (
          <EventsPairingBoard
            board={{ groups, loadId, players, ranges }}
            canEdit={!event.archivedAt && roleKeys.some((role) => eventOperationRoles.includes(role))}
            event={{
              divisions: event.divisions,
              entryForm: usesEntryForm(event.entryMode),
              id: event.id,
              isPublic: !event.archivedAt && PUBLIC_EVENT_STATUSES.includes(event.status),
              name: event.name,
              publishedAt: event.pairingPublishedAt,
              teeOffTime: event.teeOffTime,
              waitingReview: event.waitingReview,
            }}
          />
        )}
      </section>
    </main>
  );
}
