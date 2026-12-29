import Link from "next/link";

import { ScoreCardTable } from "@/components/events-score-card-table";
import { MemberSection } from "@/components/member-section";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { HOLES } from "@/lib/scoring/engine";
import { type CardStage, type CardsToType, type GroupCard, cardStage, cardStageLabels, filledHoles } from "@/lib/scoring/group-card";
import { loadEntrantCard } from "@/lib/scoring/group-load";
import type { StatusTone } from "@/lib/status";

const tones: Record<CardStage, StatusTone> = { confirmed: "success", empty: "neutral", playing: "info", ready: "warning", signing: "warning" };

/** What happens next with this player's own card. */
function nextStep(card: GroupCard, stage: CardStage, types: CardsToType) {
  if (stage === "confirmed") return "การ์ดนี้นับเป็นผลการแข่งแล้ว";
  if (stage === "signing") return card.playerConfirmed ? "คุณเซ็นแล้ว รอคนในก๊วนเซ็นรับรองอีก 1 คน" : "รอคุณเซ็นยืนยันการ์ดของตัวเอง";
  if (stage === "ready") return "ตรวจให้ตรงกันทั้งก๊วนแล้วส่งการ์ด";
  if (stage === "playing") return `กรอกแล้ว ${filledHoles(card)}/${HOLES} หลุม`;
  return types === "none" ? "มีคนจดสกอร์ให้ก๊วนของคุณ จบรอบแล้วเซ็นยืนยันการ์ดของตัวเอง" : "กรอกสกอร์ทีละหลุมจากโทรศัพท์ ไม่ต้องเข้าสู่ระบบ";
}

/** On the day: the way to the group's score page, and the state of this player's card. */
export async function EntryScorecardSection({
  hideButton = false,
  registrationId,
}: {
  /** For a page with its own button to the scores: only the state of the card is left here. */
  hideButton?: boolean;
  registrationId: string;
}) {
  const scorecard = await loadEntrantCard(registrationId);
  if (!scorecard) return null;
  const { card, groupNo, pars, types } = scorecard;
  const scoreHref = hideButton ? null : scorecard.scoreHref;
  const stage = cardStage(card);
  if (stage === "empty" && !scoreHref) return null;

  return (
    <MemberSection
      action={stage === "empty" ? null : <StatusBadge tone={tones[stage]}>{cardStageLabels[stage]}</StatusBadge>}
      description={nextStep(card, stage, types)}
      icon={appIcons.scores}
      id="scorecard"
      title="การ์ดสกอร์"
    >
      <div className="grid gap-4" data-entry-scorecard={stage}>
        {scoreHref && stage !== "confirmed" ? (
          <Link className={`${buttonClass("primary", "lg")} w-full sm:w-auto sm:justify-self-start`} href={scoreHref}>
            {stage === "signing" ? "ไปเซ็นการ์ด" : types === "own" ? "กรอกสกอร์ของคุณ" : `${types === "none" ? "ดู" : "กรอก"}สกอร์ก๊วน ${groupNo}`}
          </Link>
        ) : null}
        {stage === "empty" ? null : <ScoreCardTable card={card} name="คุณ" pars={pars} />}
      </div>
    </MemberSection>
  );
}
