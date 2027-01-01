import { ChevronDown, ListOrdered } from "lucide-react";
import Link from "next/link";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { type CompetitionRow, type ScoringPlayer, staffPlayerName } from "@/lib/scoring/data";
import { type CompetitionRules, type Leaderboard, type PlayerResult, HOLES, usesDoublePeoria, usesSystem36 } from "@/lib/scoring/engine";
import { formatHandicap } from "@/lib/scoring/handicap";

import { publishLeaderboard } from "./actions";

/** The ranking from confirmed cards, one table per division or flight, and the button that announces it. */
export function StandingsSection({
  board,
  competition,
  eventId,
  open,
  rules,
}: {
  board: Leaderboard;
  competition: CompetitionRow;
  eventId: string;
  /** Players without a confirmed card: announcing leaves them out. */
  open: ScoringPlayer[];
  rules: CompetitionRules;
}) {
  const AwardsIcon = appIcons.awards;
  const tables = board.flights.map((flight) => (
    <div key={flight.name}>
      <h3 className="mb-2 text-h3 font-semibold text-ink">{flight.name}</h3>
      <RankTable name={flight.name} rows={flight.players.map((row) => ({ ...row, rank: row.flightRank }))} rules={rules} />
    </div>
  ));
  const byDivision = rules.flightBy === "division" && tables.length > 0;
  return (
    <section className={`${card} mt-6 scroll-mt-20`} id="leaderboard">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
            <ListOrdered className="size-5 text-ink-subtle" aria-hidden="true" /> ตารางคะแนน
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            คิดจากการ์ดที่ยืนยันแล้ว <span className="tabular-nums">{board.overall.length}/{board.overall.length + open.length}</span> คน ·{" "}
            {competition.published_at ? `ประกาศผลล่าสุด ${formatThaiDateTime(competition.published_at)} (ฉบับที่ ${competition.published_version})` : "ยังไม่ประกาศผล"}
          </p>
        </div>
        {board.overall.length ? (
          <div className="flex flex-wrap gap-2">
            <form action={publishLeaderboard}>
              <input name="eventId" type="hidden" value={eventId} />
              <ConfirmSubmitButton
                className={buttonClass("primary")}
                confirmLabel="ประกาศผล"
                details={
                  open.length ? (
                    <p className="font-medium text-warning">
                      ยังไม่ยืนยัน {open.length} คน จะไม่อยู่ในผล: {open.slice(0, 8).map((player) => `${staffPlayerName(player)}${player.groupNo ? ` ก๊วน ${player.groupNo}` : ""}`).join(", ")}
                      {open.length > 8 ? " และคนอื่น" : ""}
                    </p>
                  ) : null
                }
                message={`ทุกคนจะเห็นผลนี้${competition.status === "published" ? "แทนฉบับเดิม" : " และ QR กรอกสกอร์ของทุกก๊วนจะปิด"} ผลฉบับนี้เก็บไว้เป็นประวัติ`}
                title="ประกาศผล"
                tone="primary"
              >
                {competition.status === "published" ? "ประกาศผลอีกครั้ง" : "ประกาศผล"}
              </ConfirmSubmitButton>
            </form>
            <Link className={buttonClass("secondary")} href={`/admin/events/${eventId}/results`}>
              <AwardsIcon className="size-4" aria-hidden="true" /> รางวัลและคัดตัว
            </Link>
          </div>
        ) : null}
      </div>

      {board.overall.length ? (
        <div className="mt-4 grid gap-6">
          {byDivision ? (
            <>
              {tables}
              <details className="group/all">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-brand-600 sm:min-h-0 [&::-webkit-details-marker]:hidden">
                  อันดับรวมทุกประเภท
                  <ChevronDown className="size-4 transition group-open/all:rotate-180" aria-hidden="true" />
                </summary>
                <div className="mt-2"><RankTable name="รวมทุกประเภท" rows={board.overall} rules={rules} /></div>
              </details>
            </>
          ) : (
            <>
              <div>
                {tables.length ? <h3 className="mb-2 text-h3 font-semibold text-ink">รวมทุกไฟลท์</h3> : null}
                <RankTable name="อันดับรวม" rows={board.overall} rules={rules} />
              </div>
              {tables}
            </>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3">
          <p className="text-sm text-ink-muted">ยังไม่มีการ์ดที่ยืนยันแล้ว ยืนยันการ์ดด้านบนก่อน แล้วอันดับจะขึ้นที่นี่</p>
          <a className={buttonClass("secondary", "sm")} href="#cards">ไปที่กรอกสกอร์</a>
        </div>
      )}
    </section>
  );
}

function RankTable({ name, rows, rules }: { name: string; rows: PlayerResult[]; rules: CompetitionRules }) {
  const system36 = usesSystem36(rules);
  const fromCard = system36 || usesDoublePeoria(rules);
  const showHandicap = !fromCard && rules.handicapSource !== "none";
  const showPoints = rules.format === "stableford" || system36;
  const showNet = rules.format === "stroke_net" || fromCard;
  const number = "pr-3 text-right tabular-nums";
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <caption className="sr-only">{name}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-ink-subtle">
            <th className="py-2 pr-3 font-medium" scope="col">อันดับ</th>
            <th className="pr-3 font-medium" scope="col">ผู้เล่น</th>
            {showHandicap ? <th className="pr-3 text-right font-medium" scope="col">แต้มต่อ (HC)</th> : null}
            <th className="pr-3 text-right font-medium" scope="col">สกอร์รวม (Gross)</th>
            {showPoints ? <th className="pr-3 text-right font-medium" scope="col">{system36 ? "แต้ม S36" : "สเตเบิลฟอร์ด"}</th> : null}
            {fromCard ? <th className="pr-3 text-right font-medium" scope="col">แต้มต่อจากการ์ด</th> : null}
            {showNet ? <th className="pr-3 text-right font-medium" scope="col">สกอร์สุทธิ (Net)</th> : null}
            <th className="pr-3 font-medium" scope="col">หมายเหตุ</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="py-2 pr-3 font-semibold tabular-nums text-ink">{row.rank ?? "–"}</td>
              <td className="pr-3 text-ink">
                {row.name}
                {row.teeName ? <span className="ml-1.5 text-xs text-ink-subtle">{row.teeName}</span> : null}
              </td>
              {showHandicap ? (
                <td className={number}>
                  {row.handicapIndex === null ? "" : formatHandicap(row.handicapIndex)}
                  {row.playingHandicap !== (row.handicapIndex ?? 0) ? ` (${row.playingHandicap})` : ""}
                </td>
              ) : null}
              <td className={`${number} ${rules.format === "stroke_gross" ? "font-semibold" : ""}`}>{row.gross ?? ""}</td>
              {showPoints ? <td className={`${number} font-semibold`}>{row.points ?? ""}</td> : null}
              {fromCard ? <td className={number}>{row.cardHandicap ?? row.s36Handicap ?? ""}</td> : null}
              {showNet ? <td className={`${number} font-semibold`}>{row.net ?? ""}</td> : null}
              <td className="pr-3 text-xs text-ink-muted">{!row.complete ? `ไม่ครบ (${row.holesPlayed}/${HOLES})` : row.tieBreak ? `ชนะ Countback ${row.tieBreak}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
