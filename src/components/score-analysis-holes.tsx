import { ArrowDown, ArrowUp } from "lucide-react";

import { card } from "@/components/ui/styles";
import {
  type HoleAnalysis,
  type Outcome,
  SI_GAP,
  formatPerHole,
  hardestFirst,
  holeList,
  holesFinding,
  outcomeLabels,
  outcomes,
} from "@/lib/scoring/analysis";

/** The two ways a hole can differ from its printed SI: always colour, arrow and words together. */
const differences = {
  easier: { bar: "bg-peagc-blue", icon: ArrowDown, label: "ง่ายกว่าที่สนามกำหนด" },
  harder: { bar: "bg-gold-700", icon: ArrowUp, label: "ยากกว่าที่สนามกำหนด" },
};

/** Column headings on a phone: the score against par. */
const shortOutcomes: Record<Outcome, string> = { birdie: "≤−1", bogey: "+1", double: "≥+2", par: "0" };

function Difference({ hole }: { hole: HoleAnalysis }) {
  if (!hole.differs) return null;
  const { icon: Icon, label } = differences[hole.differs];
  return (
    <>
      <Icon aria-hidden="true" className="size-3.5 shrink-0 text-ink" />
      <span className="sr-only">{label}</span>
    </>
  );
}

/** The holes from hard to easy: one bar per hole, and only the ones that played unlike their SI in colour. */
function DifficultyChart({ holes }: { holes: ReturnType<typeof hardestFirst> }) {
  const averages = holes.map((hole) => hole.average);
  const low = Math.min(0, ...averages);
  const span = Math.max(0, ...averages) - low || 1;
  const percent = (value: number) => `${(value / span) * 100}%`;
  const shown = (["harder", "easier"] as const).filter((key) => holes.some((hole) => hole.differs === key));

  return (
    <figure aria-labelledby="hole-difficulty-title" className="min-w-0">
      <figcaption>
        <span className="block text-sm font-semibold text-ink" id="hole-difficulty-title">
          เรียงจากหลุมที่ยากที่สุด
        </span>
        <span className="block text-sm text-ink-muted">ตัวเลขคือสโตรกเฉลี่ยที่เกินพาร์ แท่งยิ่งยาวยิ่งยาก</span>
      </figcaption>
      {shown.length ? (
        <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
          {shown.map((key) => {
            const { bar, icon: Icon, label } = differences[key];
            return (
              <li className="inline-flex items-center gap-1.5" key={key}>
                <span aria-hidden="true" className={`size-3 rounded-sm ${bar}`} />
                <Icon aria-hidden="true" className="size-3.5 text-ink" />
                {label}
              </li>
            );
          })}
          <li>ต่างจาก SI ตั้งแต่ {SI_GAP} อันดับ</li>
        </ul>
      ) : null}
      <ol className="mt-3">
        {holes.map((hole) => (
          <li
            className="group relative grid h-7 grid-cols-[3.75rem_minmax(0,1fr)_2.75rem_3.75rem] items-center gap-2 rounded text-sm tabular-nums outline-none hover:bg-canvas focus:bg-canvas focus-visible:outline-2 focus-visible:outline-brand-600"
            data-hole-bar={hole.hole}
            key={hole.hole}
            tabIndex={0}
          >
            <span className="font-medium text-ink">หลุม {hole.hole}</span>
            <span aria-hidden="true" className="relative h-full">
              <span className="absolute inset-y-0 w-px bg-line" style={{ left: percent(-low) }} />
              <span
                className={`absolute top-1/2 h-3 -translate-y-1/2 ${hole.average < 0 ? "rounded-l" : "rounded-r"} ${hole.differs ? differences[hole.differs].bar : "bg-ink-subtle/70"}`}
                style={{ left: percent(Math.min(0, hole.average) - low), width: percent(Math.abs(hole.average)) }}
              />
            </span>
            <span className="text-right font-semibold text-ink">{formatPerHole(hole.average)}</span>
            <span className="flex items-center justify-end gap-0.5 text-ink-muted">
              <Difference hole={hole} />
              SI {hole.strokeIndex}
            </span>
            {/* focus, not focus-visible: a tap on a phone opens it as well */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-full z-10 hidden w-56 rounded-lg border border-line bg-white p-3 shadow-card group-hover:block group-focus:block"
            >
              <span className="block text-xs text-ink-subtle">
                หลุม {hole.hole} · พาร์ {hole.par} · {hole.scores} สกอร์
              </span>
              <span className="mt-0.5 block font-semibold text-ink">
                ยากอันดับ {hole.rank} · SI {hole.strokeIndex}
              </span>
              {outcomes.map((key) => (
                <span className="flex justify-between gap-3 text-ink-muted" key={key}>
                  <span>{outcomeLabels[key]}</span>
                  <span>{hole.outcomes[key]}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

function HolesTable({ holes }: { holes: HoleAnalysis[] }) {
  const heading = "px-0.5 py-2 align-bottom text-xs font-medium text-ink-muted";
  return (
    <table className="w-full table-fixed text-center text-sm tabular-nums">
      <caption className="sr-only">สถิติของทั้ง 18 หลุม</caption>
      <thead className="border-b border-line">
        <tr>
          <th className={heading} rowSpan={2} scope="col">หลุม</th>
          <th className={heading} rowSpan={2} scope="col">พาร์</th>
          <th className={heading} rowSpan={2} scope="col">SI</th>
          <th className={heading} rowSpan={2} scope="col">
            <span className="max-sm:sr-only">ยาก</span>อันดับ
          </th>
          <th className={`${heading} w-[15%]`} rowSpan={2} scope="col">
            เฉลี่ย<span className="max-sm:sr-only">เทียบพาร์</span>
          </th>
          <th className="border-b border-line pt-2 text-xs font-medium text-ink-muted" colSpan={4} scope="colgroup">
            จำนวนคนที่ทำได้
          </th>
        </tr>
        <tr>
          {outcomes.map((key) => (
            <th className={`${heading} text-balance`} key={key} scope="col">
              <span aria-hidden="true" className="sm:hidden">{shortOutcomes[key]}</span>
              <span className="max-sm:sr-only">{outcomeLabels[key]}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {holes.map((hole) => (
          <tr data-hole-row={hole.hole} key={hole.hole}>
            <th className="py-1.5 font-semibold text-ink" scope="row">{hole.hole}</th>
            <td className="text-ink-muted">{hole.par}</td>
            <td className="text-ink-muted">{hole.strokeIndex}</td>
            <td className="text-ink">
              <span className="inline-flex items-center">
                <Difference hole={hole} />
                {hole.rank ?? "–"}
              </span>
            </td>
            <td className="font-semibold text-ink">{formatPerHole(hole.average)}</td>
            {outcomes.map((key) => (
              <td className={hole.outcomes[key] ? "text-ink" : "text-ink-subtle"} key={key}>
                {hole.outcomes[key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** How hard every hole played next to what the course prints: what stands out, one chart, the 18 holes. No names in it. */
export function HolesAnalysis({ holes, teeName }: { holes: HoleAnalysis[]; /** Whose par and SI are printed. */ teeName: string | null }) {
  const ranked = hardestFirst(holes);
  const unranked = holes.filter((hole) => hole.rank === null).map((hole) => hole.hole);

  return (
    <section aria-labelledby="holes-title" className={`${card} @container`}>
      <h2 className="text-h2 font-semibold text-ink" id="holes-title">ความยากของแต่ละหลุม</h2>
      <p className="mt-1 text-base text-ink" data-holes-finding>{holesFinding(holes)}</p>
      <div className={`mt-4 grid gap-6 ${ranked.length ? "@4xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : ""}`}>
        {ranked.length ? <DifficultyChart holes={ranked} /> : null}
        <div className="min-w-0 max-sm:-mx-4">
          <HolesTable holes={holes} />
          <div className="mt-3 space-y-1 text-sm text-ink-muted max-sm:px-4">
            {teeName ? <p>พาร์และลำดับความยาก (SI) ของ{teeName}</p> : null}
            {holes.some((hole) => hole.cards > hole.scores) ? <p>หลุมที่เก็บลูกนับเป็นดับเบิลโบกี้ขึ้นไป และไม่อยู่ในค่าเฉลี่ย</p> : null}
            {ranked.length && unranked.length ? <p>หลุม {holeList(unranked)} มีสกอร์ไม่พอจัดอันดับ</p> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
