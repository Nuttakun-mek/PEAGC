import Link from "next/link";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonSecondary, card, fieldInput, fieldLabel } from "@/components/ui/styles";
import { orUnset } from "@/lib/display";
import { prizeOrder, prizeTitle } from "@/lib/events/prizes";
import { appIcons } from "@/lib/icons";

import { applySuggestedPrizes, deletePrize } from "./actions";
import { PrizeForm } from "./prize-form";

export type PrizeRow = {
  category: string;
  event_registration_id: string | null;
  flight: string | null;
  guest_name: string | null;
  id: string;
  label: string | null;
  members: { full_name: string; nickname: string | null } | null;
  note: string | null;
  rank: number;
  source: string;
};

/**
 * Prizes of one event: winners filled from the confirmed cards, and prizes added by hand (nearest
 * to the pin, longest drive, special). Members also find theirs under their awards.
 */
export function PrizesSection({
  canEdit,
  eventId,
  failed,
  flights,
  hasCompetition,
  players,
  prizes,
}: {
  canEdit: boolean;
  eventId: string;
  failed: boolean;
  flights: string[];
  hasCompetition: boolean;
  players: { groupNo: number | null; id: string; name: string }[];
  prizes: PrizeRow[];
}) {
  const AwardsIcon = appIcons.awards;
  const DeleteIcon = appIcons.delete;
  const playerName = new Map(players.map((player) => [player.id, player.name]));
  const winner = (prize: PrizeRow) =>
    prize.members
      ? `${prize.members.full_name}${prize.members.nickname ? ` (${prize.members.nickname})` : ""}`
      : (playerName.get(prize.event_registration_id ?? "") ?? orUnset(prize.guest_name));

  return (
    <section className={`${card} mt-6 scroll-mt-20`} id="prizes">
      <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
        <AwardsIcon className="size-5 text-ink-subtle" aria-hidden="true" /> รางวัล{" "}
        {failed ? null : <span className="text-base font-medium text-ink-muted tabular-nums">{prizes.length} รายการ</span>}
      </h2>

      {failed ? (
        <p className="mt-3 text-sm text-ink-muted">โหลดรางวัลไม่สำเร็จ ลองโหลดหน้าใหม่</p>
      ) : prizes.length ? (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
          {prizeOrder(prizes).map((prize) => (
            <li className="flex items-center justify-between gap-3 px-4 py-2.5" key={prize.id}>
              <div className="min-w-0">
                <p className="font-semibold text-ink">{prizeTitle(prize)}</p>
                <p className="mt-0.5 text-sm text-ink-muted">
                  {winner(prize)}
                  {prize.note ? <span className="text-ink-subtle"> · {prize.note}</span> : null}
                </p>
                {prize.source === "leaderboard" ? <StatusBadge className="mt-1" tone="info">จากตารางคะแนน</StatusBadge> : null}
              </div>
              {canEdit ? (
                <form action={deletePrize}>
                  <input name="eventId" type="hidden" value={eventId} />
                  <input name="prizeId" type="hidden" value={prize.id} />
                  <ConfirmSubmitButton
                    aria-label={`ลบรางวัล ${prizeTitle(prize)}`}
                    className={buttonClass("ghost", "sm")}
                    confirmLabel="ลบรางวัล"
                    message={`ลบรางวัล “${prizeTitle(prize)}” ของ ${winner(prize)}?`}
                  >
                    <DeleteIcon className="size-4" aria-hidden="true" />
                  </ConfirmSubmitButton>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg bg-canvas px-4 py-3 text-sm text-ink-muted">
          {canEdit ? "ยังไม่มีรางวัล เติมผู้ชนะจากตารางคะแนน หรือเพิ่มรางวัลเองด้านล่าง" : "ยังไม่มีรางวัล"}
        </p>
      )}

      {canEdit && !failed ? (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <form action={applySuggestedPrizes} className="grid content-start gap-3 rounded-lg border border-line p-4">
            <input name="eventId" type="hidden" value={eventId} />
            <h3 className="text-h3 font-semibold text-ink">เติมผู้ชนะจากตารางคะแนน</h3>
            <p className="text-sm text-ink-muted">
              สกอร์รวมดีที่สุด สกอร์สุทธิหรือสเตเบิลฟอร์ด และชนะเลิศแต่ละไฟลท์หรือประเภท จากการ์ดที่ยืนยันแล้ว รางวัลที่เพิ่มเองไม่ถูกแทนที่
            </p>
            {hasCompetition ? null : (
              <p className="text-sm text-warning">
                ยังไม่ได้ตั้งกติกาการแข่งขัน{" "}
                <Link className="font-semibold text-brand-600 underline underline-offset-4" href={`/admin/events/${eventId}/scoring#setup`}>
                  ตั้งกติกา
                </Link>
              </p>
            )}
            <label className="block">
              <span className={fieldLabel}>ให้รางวัลกี่อันดับ</span>
              <select className={fieldInput} defaultValue="1" name="topN">
                {[1, 2, 3, 4, 5].map((value) => (
                  <option key={value} value={value}>{value === 1 ? "ที่ 1 เท่านั้น" : `ที่ 1-${value}`}</option>
                ))}
              </select>
            </label>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm text-ink">
              <input className="size-5" defaultChecked name="oneWin" type="checkbox" /> หนึ่งคนรับได้หนึ่งรางวัล
            </label>
            <SubmitButton className={`${buttonSecondary} w-full sm:w-fit`} disabled={!hasCompetition} pendingText="กำลังคำนวณ...">
              <AwardsIcon className="size-4" aria-hidden="true" />
              เติมผู้ชนะ
            </SubmitButton>
          </form>
          <PrizeForm eventId={eventId} flights={flights} players={players} />
        </div>
      ) : null}
    </section>
  );
}
