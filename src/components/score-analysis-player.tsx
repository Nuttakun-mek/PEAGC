import { ChevronDown } from "lucide-react";

import { MemberSection } from "@/components/member-section";
import { FiguresTable, GainChart, type NamedRound, RoundHolesTable, RoundNotes } from "@/components/score-analysis-round";
import { appIcons } from "@/lib/icons";
import { analyseHoles, analyseRound, averageRound, divisionOf } from "@/lib/scoring/analysis";
import { loadPlayerField } from "@/lib/scoring/analysis-load";
import { formatToPar } from "@/lib/scoring/live";

/** One confirmed round of one player: strengths, weak spots and each hole against the field. The page it sits on has checked who is looking. */
export async function PlayerAnalysis({ registrationId }: { registrationId: string }) {
  const found = await loadPlayerField(registrationId);
  const own = found?.cards.find((entry) => entry.id === registrationId);
  if (!found || !own) return null;

  const { cards, divisions, hidden, rules } = found;
  const division = divisionOf(own, divisions);
  // While staff keep the standings to themselves, the others' scores do not show through here either.
  const field = hidden ? [own] : cards.filter((entry) => divisionOf(entry, divisions) === division);
  const average = averageRound(rules, field);
  const round: NamedRound = { ...analyseRound(rules, own, analyseHoles(rules, field)), name: "คุณ" };

  return (
    <MemberSection
      description={
        average
          ? `เทียบกับค่าเฉลี่ยของการ์ดที่ยืนยันแล้ว ${field.length} ใบ${division ? ` ประเภท${division}` : ""}`
          : hidden
            ? "เทียบกับผู้เล่นคนอื่นได้หลังประกาศผล"
            : "ยังไม่มีการ์ดของผู้เล่นคนอื่นให้เทียบ"
      }
      icon={appIcons.reports}
      id="analysis"
      title="วิเคราะห์รอบของคุณ"
    >
      <div className="grid gap-6">
        <dl className="flex flex-wrap gap-x-8 gap-y-3 tabular-nums">
          {[
            { label: "รวม", note: round.toPar === null ? "" : ` (${formatToPar(round.toPar)})`, value: round.total },
            { label: "เก้าหลุมแรก", note: "", value: round.front },
            { label: "เก้าหลุมหลัง", note: "", value: round.back },
          ].map(({ label, note, value }) => (
            <div key={label}>
              <dt className="text-sm text-ink-subtle">{label}</dt>
              <dd className="text-h2 font-semibold text-ink">
                {value ?? "–"}
                {note ? <span className="text-base font-normal text-ink-muted">{note}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
        <RoundNotes average={average} round={round} />
        <GainChart rounds={[round]} />
        <details className="group/figures rounded-lg border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
            ตัวเลขทั้งหมดและสกอร์ทุกหลุม
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-subtle transition group-open/figures:rotate-180" />
          </summary>
          <div className="grid gap-6 border-t border-line p-3 sm:p-4">
            <FiguresTable average={average} rounds={[round]} />
            <RoundHolesTable rounds={[round]} />
          </div>
        </details>
      </div>
    </MemberSection>
  );
}
