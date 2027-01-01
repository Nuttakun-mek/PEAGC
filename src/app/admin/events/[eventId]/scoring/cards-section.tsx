import Link from "next/link";

import { buttonClass, card } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { type ScoringData, type ScoringPlayer, staffPlayerName } from "@/lib/scoring/data";
import { type CompetitionRules, HOLES, rulesForTee, usesDoublePeoria, usesSystem36 } from "@/lib/scoring/engine";
import { filledHoles } from "@/lib/scoring/group-card";
import { formatHandicap } from "@/lib/scoring/handicap";
import type { LiveCard } from "@/lib/scoring/live-load";

import { type CardBlock, type CardRow, CardList } from "./card-blocks";
import { clubHandicapText } from "./handicap-section";

const sources: Record<string, string> = { live: "ก๊วนกรอก", ocr: "จากสแกน" };

/** One card as the list shows it, and the list it belongs to. */
function toRow(data: ScoringData, live: Map<string, LiveCard>, rules: CompetitionRules, player: ScoringPlayer): { block: CardBlock["name"]; row: CardRow } {
  const latest = data.latestEntry.get(player.registrationId);
  const verifiedId = data.verified.get(player.registrationId);
  const working = live.get(player.registrationId);
  const typing = working && !working.submittedEntryId && !verifiedId ? working : undefined;
  const newer = typing && (!latest || typing.updatedAt > latest.created_at) ? typing : undefined;
  // The numbers to show: the newest card, or what the group typed after it.
  const holes = newer ?? latest;
  const filled = filledHoles(typing);
  const saves = data.entryCount(player.registrationId);
  const own = rulesForTee(rules, player.tee);
  const handicap = usesSystem36(rules) || usesDoublePeoria(rules) ? "จากการ์ด" : formatHandicap(player.handicapUsed.value, "ไม่มี");

  return {
    block: latest && latest.id === verifiedId ? "confirmed" : latest && !newer ? "waiting" : "open",
    row: {
      boxes: Array.from({ length: HOLES }, (_, i) => String(holes?.strokes[i] ?? (holes?.pickups[i] ? "X" : ""))),
      clubHandicap: clubHandicapText(player),
      entryId: (!newer && latest?.id) || null,
      facts: [
        player.groupNo && `ก๊วน ${player.groupNo}`,
        player.division,
        player.tee?.name,
        rules.handicapSource !== "none" && `แต้มต่อ (HC) ${handicap}`,
        saves > 1 && `${saves} การ์ด`,
        !newer && sources[latest?.source ?? ""],
      ]
        .filter(Boolean)
        .join(" · "),
      name: staffPlayerName(player),
      note: filled ? `ก๊วนกรอกแล้ว ${filled}/${HOLES} หลุม` : null,
      pars: own.pars,
      registrationId: player.registrationId,
      signed: (latest && data.confirmations.get(latest.id)) ?? { marker: false, player: false },
      startHole: player.groupStartHole,
      strokeIndex: own.strokeIndex,
      total: holes?.strokes.every((value) => value !== null) ? holes.strokes.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null,
      verifiedBefore: Boolean(verifiedId && latest && latest.id !== verifiedId),
    },
  };
}

/**
 * Every card, the ones waiting for staff first. Where groups keep their own score the rest is
 * folded: staff only need it to type for somebody.
 */
export function CardsSection({
  data,
  eventId,
  live,
  playerScoring,
  rules,
  unfold,
}: {
  data: ScoringData;
  eventId: string;
  live: Map<string, LiveCard>;
  playerScoring: boolean;
  rules: CompetitionRules;
  /** Something about one card went wrong: show them all. */
  unfold: boolean;
}) {
  const cards = data.players.map((player) => toRow(data, live, rules, player));
  const blocks: CardBlock[] = [
    { name: "waiting" as const, title: "รอยืนยัน", unfolded: true },
    { name: "open" as const, title: playerScoring ? "ยังไม่ส่งการ์ด" : "ยังไม่มีสกอร์", unfolded: unfold || !playerScoring },
    { name: "confirmed" as const, title: "ยืนยันแล้ว", unfolded: unfold },
  ].map((block) => ({ ...block, rows: cards.filter((item) => item.block === block.name).map((item) => item.row) }));
  const ScoresIcon = appIcons.scores;

  return (
    <section className={`${card} mt-6 scroll-mt-20`} id="cards">
      <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
        <ScoresIcon className="size-5 text-ink-subtle" aria-hidden="true" /> กรอกและยืนยันสกอร์
      </h2>
      <p className="mt-1 text-sm text-ink-muted">เฉพาะการ์ดที่ยืนยันแล้วนำไปจัดอันดับ · บันทึกทุกครั้งเป็นการ์ดใหม่ ไม่แก้ทับ · พิมพ์ X ถ้าเก็บลูก</p>
      {cards.length ? (
        <div className="mt-4 grid gap-3">
          {blocks.map((block) => (block.rows.length ? <CardList block={block} eventId={eventId} key={block.name} pars={rules.pars} /> : null))}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3">
          <p className="text-sm text-ink-muted">ยังไม่มีผู้เล่นในกิจกรรมนี้</p>
          <Link className={buttonClass("secondary", "sm")} href={`/admin/events/${eventId}#participants`}>ดูผู้สมัคร</Link>
        </div>
      )}
    </section>
  );
}
