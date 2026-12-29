import { ChevronDown } from "lucide-react";

import { MemberSection } from "@/components/member-section";
import { formatThaiDate, formatThaiDateShort } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { type RoundResult, formatMeanToPar, formatPerHole, parTypes, scoringProfile } from "@/lib/scoring/analysis";
import { loadMemberRounds } from "@/lib/scoring/analysis-load";
import { formatToPar } from "@/lib/scoring/live";

const TREND_ROUNDS = 10;

/** Against par over the last rounds, oldest first: a line that goes down is a player getting better. */
function Trend({ rounds }: { rounds: (RoundResult & { toPar: number })[] }) {
  const values = rounds.map((round) => round.toPar);
  const high = Math.max(...values);
  // Rounds that were all the same still need a scale.
  const span = Math.max(4, high - Math.min(...values));
  const points = rounds.map((round, i) => ({ ...round, x: ((i + 0.5) / rounds.length) * 100, y: ((high - round.toPar) / span) * 100 }));
  const best = values.lastIndexOf(Math.min(...values));

  return (
    <figure aria-labelledby="trend-title">
      <figcaption>
        <h3 className="text-h3 font-semibold text-ink" id="trend-title">เทียบพาร์ {rounds.length} รอบล่าสุด</h3>
        <span className="block text-sm text-ink-muted">เส้นลง = ดีขึ้น</span>
      </figcaption>
      <div className="relative mx-1 mb-6 mt-8 h-24">
        <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 100">
          <polyline
            className="fill-none stroke-peagc-blue"
            points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
            strokeLinejoin="round"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {points.map(({ date, name, toPar, total, x, y }, i) => (
          <div
            aria-label={`${formatThaiDate(date)} ${name}: ${total} สโตรก เทียบพาร์ ${formatToPar(toPar)}`}
            className="group absolute -inset-y-3 rounded outline-none focus-visible:outline-2 focus-visible:outline-brand-600"
            key={i}
            role="img"
            style={{ left: `${x - 50 / points.length}%`, width: `${100 / points.length}%` }}
            tabIndex={0}
          >
            <span aria-hidden="true" className="absolute inset-x-0 inset-y-3">
              <span className="absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-peagc-blue ring-2 ring-white" style={{ top: `${y}%` }} />
              {i === best || i === points.length - 1 ? (
                <span className="absolute left-1/2 -mt-6 -translate-x-1/2 text-xs font-semibold leading-none tabular-nums text-ink" style={{ top: `${y}%` }}>
                  {formatToPar(toPar)}
                </span>
              ) : null}
            </span>
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute bottom-full z-10 hidden w-44 rounded-lg border border-line bg-white p-3 text-sm shadow-card group-hover:block group-focus:block ${i < points.length / 2 ? "left-0" : "right-0"}`}
            >
              <span className="block text-xs text-ink-subtle">{formatThaiDate(date)}</span>
              <span className="block break-words text-ink-muted">{name}</span>
              <span className="block font-semibold tabular-nums text-ink">
                {total} ({formatToPar(toPar)})
              </span>
            </span>
          </div>
        ))}
        <span className="absolute left-0 top-full mt-3 text-xs text-ink-subtle">{formatThaiDateShort(rounds[0].date)}</span>
        <span className="absolute right-0 top-full mt-3 text-xs text-ink-subtle">{formatThaiDateShort(rounds[rounds.length - 1].date)}</span>
      </div>
    </figure>
  );
}

/** A member's confirmed competition rounds together. The page it sits on has checked who is looking. */
export async function MemberScoringProfile({ memberId }: { memberId: string }) {
  const profile = scoringProfile(await loadMemberRounds(memberId));
  if (!profile) return null;
  const { average, best, rounds } = profile;
  const recent = rounds.filter((round): round is RoundResult & { toPar: number } => round.toPar !== null).slice(0, TREND_ROUNDS).reverse();

  return (
    <MemberSection description={`จากการ์ดที่ยืนยันแล้ว ${rounds.length} รอบ`} icon={appIcons.reports} id="scoring-profile" title="สถิติการแข่งขัน">
      <div className="grid gap-6">
        <dl className="grid gap-x-8 gap-y-4 tabular-nums sm:grid-cols-3">
          <div>
            <dt className="text-sm text-ink-subtle">เฉลี่ยเทียบพาร์</dt>
            <dd className="text-h2 font-semibold text-ink">{average.toPar === null ? "–" : formatMeanToPar(average.toPar)}</dd>
            {average.total === null ? null : <dd className="text-sm text-ink-muted">รอบละ {average.total.toFixed(1)} สโตรก</dd>}
          </div>
          <div>
            <dt className="text-sm text-ink-subtle">ดีที่สุด</dt>
            <dd className="text-h2 font-semibold text-ink">{best ? formatToPar(best.toPar) : "–"}</dd>
            {best ? (
              <dd className="break-words text-sm text-ink-muted">
                {best.total} สโตรก · {best.name} · {formatThaiDate(best.date)}
              </dd>
            ) : null}
          </div>
          <div>
            <dt className="text-sm text-ink-subtle">เฉลี่ยต่อหลุม</dt>
            {parTypes.map((par) => (
              <dd className="flex max-w-40 justify-between text-base text-ink" key={par}>
                หลุมพาร์ {par} <span className="font-semibold">{formatPerHole(average.byPar[par])}</span>
              </dd>
            ))}
          </div>
        </dl>
        {recent.length > 1 ? <Trend rounds={recent} /> : null}
        <details className="group/rounds rounded-lg border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
            ทุกรอบ
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-subtle transition group-open/rounds:rotate-180" />
          </summary>
          <ul className="divide-y divide-line border-t border-line px-4">
            {rounds.map(({ date, name, toPar, total }, i) => (
              <li className="flex items-baseline justify-between gap-3 py-2.5" key={i}>
                <span className="min-w-0">
                  <span className="block break-words text-base text-ink">{name}</span>
                  <span className="block text-sm text-ink-muted">{formatThaiDate(date)}</span>
                </span>
                <span className="shrink-0 text-base tabular-nums text-ink">
                  {toPar === null ? <span className="text-sm text-ink-muted">ไม่มีสกอร์รวม</span> : <><span className="font-semibold">{total}</span> ({formatToPar(toPar)})</>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </MemberSection>
  );
}
