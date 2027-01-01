import { ChevronDown } from "lucide-react";
import Link from "next/link";

import { buttonClass, card, fieldHint, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { type ScoringData, type ScoringPlayer, staffPlayerName } from "@/lib/scoring/data";
import { type CompetitionRules, handicapSourceLabels, playerPlayingHandicap, usesDoublePeoria, usesSystem36 } from "@/lib/scoring/engine";
import { PCC_MAX, PCC_MIN, formatHandicap, formatPcc } from "@/lib/scoring/handicap";

import { savePlayingConditions, setOfficialHandicap } from "./actions";

/** PCC choices with what each means on the day. */
const pccOptions: { label: string; value: number }[] = Array.from({ length: PCC_MAX - PCC_MIN + 1 }, (_, i) => PCC_MIN + i).map((value) => ({
  label: `${formatPcc(value)} · ${
    value < 0 ? "สนามง่ายกว่าปกติ" : value === 0 ? "ปกติ" : value === 1 ? "ยากกว่าปกติ" : value === 2 ? "ยากมาก" : "ยากที่สุด (ลมแรง ฝนตก)"
  }`,
  value,
}));

/** "แต้มต่อชมรม 14.2 · 8 รอบ" / "ตั้งต้น 18.0" */
export function clubHandicapText(player: ScoringPlayer) {
  if (player.clubHandicap !== null) {
    const cap = player.clubDetail?.cap;
    return `${formatHandicap(player.clubHandicap)} · ${player.clubRounds} รอบ${cap ? ` · ${cap === "hard" ? "hard cap" : "soft cap"}` : ""}`;
  }
  if (player.handicap !== null) return `ตั้งต้น ${formatHandicap(player.handicap)}${player.clubRounds ? ` · ${player.clubRounds} รอบ` : ""}`;
  return player.clubRounds ? `ยังไม่มี · ${player.clubRounds} รอบ` : "ยังไม่มี";
}

/** The handicap every player gets here, and the day's conditions for the club handicap. Folded: rarely needed. */
export function HandicapSection({ data, eventId, open, rules }: { data: ScoringData; eventId: string; open: boolean; rules: CompetitionRules }) {
  const fromCard = usesSystem36(rules) || usesDoublePeoria(rules);
  const MembersIcon = appIcons.members;
  const SaveIcon = appIcons.save;
  return (
    <details className={`${card} group/hc mt-6 scroll-mt-20`} id="handicaps" open={open}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 sm:min-h-0 [&::-webkit-details-marker]:hidden">
        <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
          <MembersIcon className="size-5 text-ink-subtle" aria-hidden="true" /> แต้มต่อผู้เล่น
        </h2>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand-600">
          ดู <span className="tabular-nums">{data.players.length}</span> คน
          <ChevronDown className="size-4 transition group-open/hc:rotate-180" aria-hidden="true" />
        </span>
      </summary>
      <p className="mt-2 text-sm text-ink-muted">
        แต้มต่อชมรม = เฉลี่ย 8 รอบที่ดีที่สุดจาก 20 รอบล่าสุดก่อนวันแข่ง (นับเฉพาะรอบที่มี Course rating และ Slope) ·
        รายการนี้ใช้ <span className="font-semibold text-ink">{handicapSourceLabels[rules.handicapSource]}</span> ·
        แต้มต่อสนาม = แต้มต่อ × Slope ÷ 113 + (Course rating − พาร์) ของทีที่ผู้เล่นคนนั้นตี ·{" "}
        <Link className="font-medium text-brand-600 hover:underline" href={`/admin/events/${eventId}#tees`}>ตั้งทีรายคน</Link> ·{" "}
        <Link className="font-medium text-brand-600 hover:underline" href="/admin/events/handicap">กติกาแต้มต่อชมรม</Link>
      </p>

      <form action={savePlayingConditions} className="mt-4 grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-[minmax(0,16rem)_auto_minmax(0,1fr)] sm:items-end">
        <input name="eventId" type="hidden" value={eventId} />
        <label className="block">
          <span className={fieldLabel}>สภาพสนามวันแข่ง (PCC)</span>
          <select className={fieldInput} defaultValue={String(data.pcc)} disabled={!data.golfRound3} name="pcc">
            {pccOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <button className={buttonClass("secondary")} disabled={!data.golfRound3} type="submit">
          <SaveIcon className="size-4" aria-hidden="true" />
          บันทึก PCC
        </button>
        <p className={`${fieldHint} sm:mt-0`}>
          ใช้คิดแต้มต่อชมรมเท่านั้น ไม่เปลี่ยนอันดับวันนี้ · ตั้ง +1 ถึง +3 เมื่อวันนั้นเกือบทุกคนตีแย่กว่าปกติชัดเจน (ลม ฝน สนามเปียก) และ -1 เมื่อง่ายผิดปกติ ·
          differential = 113 ÷ Slope × (สกอร์ปรับแล้ว − Course rating − PCC)
        </p>
      </form>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-subtle">
              <th className="py-2 pr-3 font-medium" scope="col">ผู้เล่น</th>
              <th className="py-2 pr-3 font-medium" scope="col">ที</th>
              <th className="py-2 pr-3 font-medium" scope="col">แต้มต่อชมรม</th>
              <th className="py-2 pr-3 font-medium" scope="col">Handicap Index ทางการ</th>
              <th className="py-2 pr-3 text-right font-medium" scope="col">ใช้ในรายการนี้</th>
              <th className="py-2 pr-3 text-right font-medium" scope="col">แต้มต่อสนาม</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.players.map((player) => (
              <tr key={player.registrationId}>
                <td className="py-2 pr-3 font-semibold text-ink">{staffPlayerName(player)}</td>
                <td className={`whitespace-nowrap py-2 pr-3 ${player.tee ? "font-medium text-ink" : "text-ink-muted"}`}>{player.tee?.name ?? rules.teeName ?? "ทีหลัก"}</td>
                <td className="py-2 pr-3 tabular-nums text-ink-muted">{player.memberId ? clubHandicapText(player) : "แขก"}</td>
                <td className="py-2 pr-3">
                  {player.memberId ? (
                    <form action={setOfficialHandicap} className="flex items-center gap-2">
                      <input name="eventId" type="hidden" value={eventId} />
                      <input name="memberId" type="hidden" value={player.memberId} />
                      <label className="sr-only" htmlFor={`hi-${player.registrationId}`}>Handicap Index ทางการของ {player.name}</label>
                      <input
                        className={`${fieldInputClass("sm", { margin: false })} w-24 tabular-nums`}
                        defaultValue={player.officialHandicap === null ? "" : formatHandicap(player.officialHandicap)}
                        id={`hi-${player.registrationId}`}
                        inputMode="decimal"
                        name="officialIndex"
                        placeholder="ไม่มี"
                      />
                      <button className={buttonClass("secondary", "sm")} type="submit">
                        <SaveIcon className="size-4" aria-hidden="true" />
                        บันทึก
                      </button>
                    </form>
                  ) : null}
                </td>
                <td className="py-2 pr-3 text-right font-semibold tabular-nums text-ink">{fromCard ? "คิดจากการ์ด" : formatHandicap(player.handicapUsed.value, "ไม่มี")}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-ink">
                  {fromCard || rules.handicapSource === "none" || player.handicapUsed.value === null ? (
                    <span className="text-ink-subtle">–</span>
                  ) : (
                    playerPlayingHandicap(rules, player.handicapUsed.value, player.tee)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
