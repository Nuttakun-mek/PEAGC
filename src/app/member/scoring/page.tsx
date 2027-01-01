import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { LiveScorer } from "@/components/live-scorer";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { formatLabels } from "@/lib/scoring/engine";
import { loadMemberGroup } from "@/lib/scoring/group-load";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { confirmLiveCard, loadLiveGroup, saveLiveHole, submitLiveCard } from "./actions";

type PageProps = { searchParams: Promise<{ bypass?: string; event?: string; status?: string }> };

export const dynamic = "force-dynamic";

const statusMessages: Record<string, string> = {
  "live-closed": "การแข่งปิดรับสกอร์จากก๊วนแล้ว ติดต่อเจ้าหน้าที่สกอร์",
  "live-confirm-denied": "ยืนยันการ์ดใบนี้ไม่ได้ ยืนยันได้เฉพาะการ์ดของตัวเองหรือของคนในก๊วน",
  "live-confirm-failed": "ยืนยันการ์ดไม่สำเร็จ ลองอีกครั้ง",
  "live-incomplete": "การ์ดยังไม่ครบ 18 หลุม กรอกให้ครบก่อนส่ง",
  "live-invalid": "ข้อมูลไม่ถูกต้อง ลองอีกครั้ง",
  "live-locked": "การ์ดนี้ยืนยันแล้ว แก้จากหน้านี้ไม่ได้",
  "live-marker-confirmed": "ยืนยันในฐานะ marker แล้ว",
  "live-not-allowed": "ส่งการ์ดใบนี้ไม่ได้ เจ้าหน้าที่กำหนดให้คนอื่นเป็นคนลงสกอร์",
  "live-not-found": "ไม่พบผู้เล่นคนนี้ในการแข่ง",
  "live-player-confirmed": "ยืนยันการ์ดของคุณแล้ว ต่อไปให้คนในก๊วนยืนยันในฐานะ marker",
  "live-player-first": "ให้เจ้าของการ์ดยืนยันก่อน แล้ว marker จึงยืนยันได้",
  "live-submit-failed": "ส่งการ์ดไม่สำเร็จ ลองอีกครั้ง",
  "live-submitted": "ส่งการ์ดแล้ว ต่อไปให้เจ้าของการ์ดยืนยัน",
  "live-superseded": "มีการ์ดใหม่กว่าแล้ว รีเฟรชหน้าแล้วยืนยันใบล่าสุด",
  "live-unchanged": "การ์ดนี้ส่งไว้แล้ว ไม่มีอะไรเปลี่ยน",
  "live-verified": "ยืนยันครบแล้ว การ์ดนี้นับเป็นผลการแข่ง",
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <Link className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href="/member">
          <ArrowLeft className="size-4" aria-hidden="true" />
          หน้าสมาชิก
        </Link>
        {children}
      </div>
    </main>
  );
}

/**
 * "กรอกสกอร์ก๊วน": on the day of a competition with group scoring on, a player keeps score for
 * their pairing group (or only follows it, where staff named somebody else) hole by hole, then hands
 * in each card for the usual confirmation.
 */
export default async function MemberScoringPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "member", nextPath: "/member/scoring", requiredRole: "member", searchParams: query });
  const statusMessage = query.status ? statusMessages[query.status] : null;
  const banner = statusMessage ? <StatusBanner className="mt-4" floating tone={toneForStatus(query.status)}>{statusMessage}</StatusBanner> : null;

  if (access.isBypass) {
    return (
      <Shell>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">กรอกสกอร์ก๊วน</h1>
        <p className={`${card} mt-4 text-base text-ink-muted`}>หน้านี้ต้องเข้าสู่ระบบด้วยบัญชีสมาชิกจริง</p>
      </Shell>
    );
  }

  const supabase = await createClient();
  const { data: rows, error } = await supabase.rpc("my_live_scoring");
  if (error && classifyDbError(error) !== "schema-outdated") logDbError("member.live_scoring", error);
  const mine = ((error ? [] : rows) ?? []) as { event_id: string; event_registration_id: string; is_me: boolean }[];
  const eventIds = [...new Set(mine.map((row) => row.event_id))];
  const eventId = query.event && eventIds.includes(query.event) ? query.event : eventIds[0];

  if (!eventId) {
    return (
      <Shell>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">กรอกสกอร์ก๊วน</h1>
        {banner}
        <div className={`${card} mt-4`} data-live-empty>
          <p className="text-base text-ink">ตอนนี้ยังไม่มีการแข่งที่เปิดให้ก๊วนกรอกสกอร์</p>
          <p className="mt-1 text-sm text-ink-muted">
            เปิดได้ในวันแข่ง เมื่อผู้จัดเปิดให้ก๊วนกรอกสกอร์ และคุณมีชื่ออยู่ในก๊วนแล้ว ถ้าวันนี้มีแข่งแต่ยังไม่เห็น ถามเจ้าหน้าที่สกอร์
          </p>
        </div>
      </Shell>
    );
  }

  // Reads with the service role after the database said which players the caller may see.
  const seen = mine.filter((row) => row.event_id === eventId);
  const me = seen.find((row) => row.is_me)?.event_registration_id ?? null;
  const live = await loadMemberGroup(eventId, seen.map((row) => row.event_registration_id), me);
  if (!live) {
    return (
      <Shell>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">กรอกสกอร์ก๊วน</h1>
        <p className={`${card} mt-4 text-base text-ink-muted`}>โหลดการแข่งไม่สำเร็จ ลองรีเฟรชหน้า</p>
      </Shell>
    );
  }
  const { boardHref, event, group, players } = live;

  return (
    <Shell>
      <header className="mt-2">
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">กรอกสกอร์ก๊วน</h1>
        <p className="mt-1 text-base text-ink-muted">
          {event.name} · {formatThaiDateLong(event.date)}
        </p>
        <p className="mt-1 text-sm text-ink-muted tabular-nums">
          {group ? `ก๊วน ${group.no} · ` : ""}
          เริ่มหลุม {group?.startHole ?? 1}
          {group?.teeTime ? ` · ออกตัว ${formatThaiTime(group.teeTime)}` : ""} · {formatLabels[live.format]}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {eventIds.length > 1
            ? eventIds
                .filter((id) => id !== eventId)
                .map((id) => (
                  <Link className={buttonClass("secondary", "sm")} href={`/member/scoring?event=${id}`} key={id}>
                    การแข่งอื่นวันนี้
                  </Link>
                ))
            : null}
          {boardHref ? (
            <Link className={buttonClass("secondary", "sm")} href={boardHref} target="_blank">
              <ExternalLink className="size-4" aria-hidden="true" />
              ดูผลสด
            </Link>
          ) : null}
        </div>
      </header>
      {banner}
      <div className="mt-4">
        <LiveScorer
          confirmAction={confirmLiveCard}
          // A hand-in or confirmation starts the scorer afresh from the saved state.
          key={players.map((player) => `${player.card.entryId}:${player.card.handedIn}:${player.card.playerConfirmed}:${player.card.markerConfirmed}:${player.locked}`).join("|")}
          eventId={eventId}
          metric={live.metric}
          onLoad={me ? loadLiveGroup.bind(null, me) : undefined}
          onSave={saveLiveHole}
          players={players}
          rule={live.rule}
          startHole={group?.startHole ?? 1}
          submitAction={submitLiveCard}
        />
      </div>
    </Shell>
  );
}
