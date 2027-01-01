import { ChevronDown, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EventsPublicShell } from "@/components/events-public-shell";
import { LiveScorer } from "@/components/live-scorer";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { type ScoreLink, loadScoreLink } from "@/lib/scoring/group-load";

import { checkGroupScorer, handInGroupCards, loadGroupCards, saveGroupHole, signGroupCards } from "./actions";

// Whoever has the link keeps the group's score, so the link must not travel: no referrer, no search
// engine, never cached.
export const metadata: Metadata = { referrer: "no-referrer", robots: { follow: false, index: false }, title: "กรอกสกอร์ก๊วน" };
export const dynamic = "force-dynamic";

const title = "text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600";

/** /score/<link>: what a group sees after scanning the QR on its card, without signing in. */
export default async function GroupScorePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await loadScoreLink(token);

  if (!link) {
    return (
      <EventsPublicShell>
        <Notice state="unknown" title="QR หรือลิงก์นี้ใช้ไม่ได้">
          อาจมีใบใหม่แทนใบนี้แล้ว สแกน QR ใบล่าสุดของก๊วน หรือถามเจ้าหน้าที่สกอร์
        </Notice>
      </EventsPublicShell>
    );
  }

  const { boardHref, event, group } = link;
  if (link.state !== "ok" || !link.players.length) {
    return (
      <EventsPublicShell>
        <GroupHeader link={link} />
        <ClosedNotice link={link} />
      </EventsPublicShell>
    );
  }

  return (
    <EventsPublicShell>
      <GroupHeader link={link}>
        <div className="mt-3 flex flex-wrap items-start gap-2">
          {boardHref ? (
            // A new tab: with a weak signal the way back to this page could fail.
            <Link className={buttonClass("secondary", "sm")} href={boardHref} target="_blank">
              <ExternalLink className="size-4" aria-hidden="true" />
              ดูตารางคะแนนสด
            </Link>
          ) : null}
          <details className="group/how min-w-0 basis-64 rounded-lg border border-line bg-white">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-semibold text-brand-600 [&::-webkit-details-marker]:hidden sm:min-h-9">
              วิธีกรอก
              <ChevronDown className="size-4 transition group-open/how:rotate-180" aria-hidden="true" />
            </summary>
            <ol className="grid list-decimal gap-1.5 border-t border-line py-3 pl-8 pr-3 text-base text-ink">
              <li>จบหลุมแล้วใส่จำนวนที่ตีของแต่ละคน แตะครั้งแรกได้เท่าพาร์ แล้วกด + หรือ −</li>
              <li>ไม่ได้ตีจนลงหลุม กด “เก็บลูก”</li>
              <li>ไม่มีสัญญาณก็กรอกต่อได้ ระบบเก็บไว้ในเครื่องแล้วส่งให้เอง</li>
              <li>ครบ 18 หลุมแล้วส่งการ์ด จากนั้นทุกคนเซ็นด้วยเลขท้ายเบอร์โทรของตัวเอง</li>
            </ol>
          </details>
        </div>
      </GroupHeader>
      <div className="mt-4">
        <LiveScorer
          eventId={event.id}
          link={{
            boardHref,
            checkWho: checkGroupScorer.bind(null, token),
            handIn: handInGroupCards.bind(null, token),
            sign: signGroupCards.bind(null, token),
          }}
          metric={link.metric}
          onLoad={loadGroupCards.bind(null, token)}
          onSave={saveGroupHole.bind(null, token)}
          players={link.players}
          rule={link.rule}
          startHole={group.startHole}
          storageId={group.id}
        />
      </div>
    </EventsPublicShell>
  );
}

function GroupHeader({ children, link: { event, group } }: { children?: React.ReactNode; link: ScoreLink }) {
  return (
    <header>
      <h1 className={title}>ก๊วน {group.no}</h1>
      <p className="mt-1 text-base text-ink">
        {event.name} · {formatThaiDateLong(event.date)}
      </p>
      <p className="text-base text-ink-muted tabular-nums">
        เริ่มหลุม {group.startHole}
        {group.teeTime ? ` · ออกตัว ${formatThaiTime(group.teeTime)}` : ""}
      </p>
      {children}
    </header>
  );
}

function Notice({ action, children, state, title: heading }: { action?: React.ReactNode; children: React.ReactNode; state: string; title: string }) {
  return (
    <section className={`${card} mt-4`} data-score-link={state}>
      <h2 className="text-h2 font-semibold text-ink">{heading}</h2>
      <p className="mt-1 text-base text-ink-muted">{children}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </section>
  );
}

/** Why nothing can be entered now, and what to do about it. */
function ClosedNotice({ link: { boardHref, event, published, state } }: { link: ScoreLink }) {
  const board = boardHref ? <Link className={buttonClass("primary", "lg")} href={boardHref}>{published ? "ดูผลการแข่งขัน" : "ดูตารางคะแนนสด"}</Link> : null;
  if (state === "ok") return <Notice state="empty" title="ก๊วนนี้ยังไม่มีผู้เล่น">ถามเจ้าหน้าที่สกอร์ว่าคุณอยู่ก๊วนไหน แล้วสแกน QR ของก๊วนนั้น</Notice>;
  if (state === "off") return <Notice state={state} title="เจ้าหน้าที่ปิด QR ของก๊วนนี้ไว้">ถ้ากำลังแข่งอยู่ บอกเจ้าหน้าที่สกอร์ให้เปิดก่อน แล้วโหลดหน้านี้ใหม่</Notice>;
  if (state === "early") {
    return (
      <Notice state={state} title={`เปิดให้กรอกสกอร์ ${formatThaiDateLong(event.date)}`}>
        วันนั้นสแกน QR ใบเดิมหรือเปิดลิงก์นี้อีกครั้ง กรอกได้ทันทีโดยไม่ต้องสมัครหรือเข้าสู่ระบบ
      </Notice>
    );
  }
  return published ? (
    <Notice action={board} state={state} title="ประกาศผลแล้ว">หน้ากรอกสกอร์ของทุกก๊วนปิดแล้ว ถ้าสกอร์ไม่ตรง ติดต่อเจ้าหน้าที่สกอร์</Notice>
  ) : (
    <Notice action={board} state={state} title="ตอนนี้ยังกรอกสกอร์ไม่ได้">
      เจ้าหน้าที่ยังไม่เปิดรับสกอร์จากก๊วน หรือปิดรับไปแล้ว ถ้ากำลังแข่งอยู่ บอกเจ้าหน้าที่สกอร์
    </Notice>
  );
}
