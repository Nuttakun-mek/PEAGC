import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { LiveScorer, type LiveScorerPlayer } from "@/components/live-scorer";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { loadScoringData } from "@/lib/scoring/data";
import { HOLES, formatLabels, playingHandicapFor, rulesForTee, strokesReceived } from "@/lib/scoring/engine";
import { liveMetric } from "@/lib/scoring/live";
import { loadLiveCards, loadLiveSettings } from "@/lib/scoring/live-load";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { confirmLiveCard, saveLiveHole, submitLiveCard } from "./actions";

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
  "live-not-allowed": "คุณไม่ได้อยู่ในก๊วนของผู้เล่นคนนี้",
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
 * their whole pairing group hole by hole, then hands in each card for the usual confirmation.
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

  // Reads with the service role after the database said which players the caller may score for.
  const admin = createAdminClient();
  const adminClient = admin as unknown as Awaited<ReturnType<typeof createClient>>;
  const { data: event } = await admin.from("events").select("club_id").eq("id", eventId).maybeSingle();
  const data = event ? await loadScoringData(adminClient, event.club_id, eventId) : null;
  if (!data?.event || !data.competition || !data.rules) {
    return (
      <Shell>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">กรอกสกอร์ก๊วน</h1>
        <p className={`${card} mt-4 text-base text-ink-muted`}>โหลดการแข่งไม่สำเร็จ ลองรีเฟรชหน้า</p>
      </Shell>
    );
  }
  const rules = data.rules;
  const [cards, settings] = await Promise.all([loadLiveCards(adminClient, data.competition.id), loadLiveSettings(adminClient, data.competition.id)]);
  const allowed = new Map(mine.filter((row) => row.event_id === eventId).map((row) => [row.event_registration_id, row.is_me]));
  const group = data.players
    .filter((player) => allowed.has(player.registrationId))
    .sort((a, b) => Number(allowed.get(b.registrationId)) - Number(allowed.get(a.registrationId)) || a.name.localeCompare(b.name, "th"));
  const me = group.find((player) => allowed.get(player.registrationId));
  const startHole = me?.groupStartHole ?? group[0]?.groupStartHole ?? 1;
  const metric = liveMetric(rules);
  const { data: groupRow } = me
    ? await admin.from("event_registrations").select("event_pairing_groups(tee_time)").eq("id", me.registrationId).maybeSingle()
    : { data: null };
  const teeTime = (groupRow as { event_pairing_groups: { tee_time: string | null } | null } | null)?.event_pairing_groups?.tee_time ?? null;

  const players: LiveScorerPlayer[] = group.map((player) => {
    const own = rulesForTee(rules, player.tee);
    const working = cards.get(player.registrationId);
    const latest = data.latestEntry.get(player.registrationId);
    const confirmations = latest ? data.confirmations.get(latest.id) : undefined;
    const source = working ?? latest;
    return {
      card: {
        entryId: latest?.id ?? null,
        handedIn: Boolean(latest && (!working || working.submittedEntryId === latest.id)),
        markerConfirmed: Boolean(confirmations?.marker),
        playerConfirmed: Boolean(confirmations?.player),
      },
      guest: !player.memberId,
      isMe: Boolean(allowed.get(player.registrationId)),
      locked: data.verified.has(player.registrationId),
      name: player.nickname ? `${player.name} (${player.nickname})` : player.name,
      pars: own.pars,
      pickups: Array.from({ length: HOLES }, (_, i) => Boolean(source?.pickups[i])),
      received: strokesReceived(playingHandicapFor(own, player.handicapUsed.value), own.strokeIndex),
      registrationId: player.registrationId,
      strokeIndex: own.strokeIndex,
      strokes: Array.from({ length: HOLES }, (_, i) => source?.strokes[i] ?? null),
    };
  });

  return (
    <Shell>
      <header className="mt-2">
        <h1 className="text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">กรอกสกอร์ก๊วน</h1>
        <p className="mt-1 text-base text-ink-muted">
          {data.event.name} · {formatThaiDateLong(data.event.event_date)}
        </p>
        <p className="mt-1 text-sm text-ink-muted tabular-nums">
          {me?.groupNo ? `ก๊วน ${me.groupNo} · ` : ""}
          เริ่มหลุม {startHole}
          {teeTime ? ` · ออกตัว ${formatThaiTime(teeTime)}` : ""} · {formatLabels[rules.format]}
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
          {!settings.boardHidden ? (
            <Link className={buttonClass("secondary", "sm")} href={`/events/${eventId}/leaderboard`} target="_blank">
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
          metric={metric}
          onSave={saveLiveHole}
          players={players}
          startHole={startHole}
          submitAction={submitLiveCard}
        />
      </div>
    </Shell>
  );
}
