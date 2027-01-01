import { SubmitButton } from "@/components/submit-button";
import { buttonClass, card, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import type { CompetitionRow } from "@/lib/scoring/data";
import { type ScorerMode, parseScorerMode, scorerModeLabels } from "@/lib/scoring/group-card";

import { saveLiveSettings } from "./actions";

const modeHints: Record<ScorerMode, string> = {
  group: "คนไหนในก๊วนสแกน QR ก็กรอกให้ทั้งก๊วนได้ หลายเครื่องพร้อมกันได้",
  one: "เลือกชื่อผู้จดของแต่ละก๊วนในรายการก๊วนด้านบน ก๊วนที่ยังไม่เลือก ทุกคนลงได้",
  own: "ผู้เล่นเลือกชื่อและใส่เลขท้ายเบอร์โทรก่อนกรอก คนที่ไม่มีเบอร์ในระบบ เจ้าหน้าที่กรอกแทน",
};

const row = "flex min-h-11 items-start gap-3 text-base text-ink";
const box = "mt-1 size-5 shrink-0 accent-brand-600";

/** Whether the groups keep their own score, who types it, and whether the standings show meanwhile. */
export function LiveSection({ competition, eventId }: { competition: CompetitionRow; eventId: string }) {
  const mode = parseScorerMode(competition.scorer_mode);
  const ScoresIcon = appIcons.scores;
  return (
    <section className={`${card} mt-6 scroll-mt-20`} id="live">
      <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
        <ScoresIcon className="size-5 text-ink-subtle" aria-hidden="true" /> ให้ก๊วนกรอกสกอร์เองและผลสด
      </h2>
      <p className="mt-1 text-sm text-ink-muted">
        ผู้เล่นกรอกบนมือถือทีละหลุม จาก QR ของก๊วนหรือหน้าสมาชิก เปิดเองเฉพาะวันแข่งและวันถัดไป จบรอบแล้วส่งการ์ดและเซ็นรับรองกัน
      </p>
      <form action={saveLiveSettings} className="group/live mt-4 grid gap-4">
        <input name="eventId" type="hidden" value={eventId} />
        <label className={row}>
          <input className={box} defaultChecked={competition.player_scoring} name="playerScoring" type="checkbox" />
          <span>
            ให้ก๊วนกรอกสกอร์เอง
            <span className="block text-sm text-ink-muted">ปิดอยู่ = เจ้าหน้าที่กรอกหรือสแกนการ์ด</span>
          </span>
        </label>
        {/* Only a question once the switch above is on; the browser follows the switch by itself. */}
        <fieldset className="hidden pl-8 group-has-[[name=playerScoring]:checked]/live:block">
          <legend className={fieldLabel}>ใครเป็นคนลงสกอร์</legend>
          <div className="mt-1.5 grid gap-2 lg:grid-cols-3">
            {(Object.keys(scorerModeLabels) as ScorerMode[]).map((value) => (
              <label className="flex items-start gap-3 rounded-lg border border-line p-3 text-ink has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50" key={value}>
                <input className={box} defaultChecked={value === mode} name="scorerMode" type="radio" value={value} />
                <span>
                  {scorerModeLabels[value]}
                  <span className="block text-sm text-ink-muted">{modeHints[value]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className={row}>
          <input className={box} defaultChecked={competition.live_board_hidden} name="boardHidden" type="checkbox" />
          <span>
            ซ่อนผลสดจนกว่าจะประกาศผล
            <span className="block text-sm text-ink-muted">ใช้ช่วงท้ายเพื่อลุ้นตอนประกาศ เจ้าหน้าที่ยังเห็นความคืบหน้าในหน้านี้</span>
          </span>
        </label>
        <div>
          <SubmitButton className={`${buttonClass("primary")} w-full sm:w-auto`}>บันทึกการตั้งค่า</SubmitButton>
        </div>
      </form>
    </section>
  );
}
