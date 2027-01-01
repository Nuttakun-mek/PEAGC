import { ChevronDown } from "lucide-react";

import { formatThaiDateShort } from "@/lib/display";
import { type MeritRow, formatMeritPoints, meritWeightLabels } from "@/lib/scoring/merit";

export type MeritStandingsEvent = { date: string; id: string; name: string; weight: number };

type Props = {
  bestOf: number;
  events: MeritStandingsEvent[];
  /** Highlighted row ("คุณ"). */
  meId?: string | null;
  names: Map<string, { name: string; sub?: string | null }>;
  rows: MeritRow[];
};

function positionText(position: number | null, tied: boolean) {
  if (position === null) return "ไม่ครบ";
  return `${tied ? "ร่วม " : ""}อันดับ ${position}`;
}

/**
 * Season standings: one row per member, opened to show the points of each event. Events outside
 * the best N are struck through. Works on a phone (no wide table).
 */
export function MeritStandings({ bestOf, events, meId, names, rows }: Props) {
  const eventById = new Map(events.map((event) => [event.id, event]));
  return (
    <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line" data-merit-standings>
      {rows.map((row) => {
        const me = row.memberId === meId;
        const label = names.get(row.memberId);
        const dropped = row.events.filter((score) => !score.counted).length;
        return (
          <li className={me ? "bg-brand-50" : undefined} data-merit-row={row.memberId} key={row.memberId}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-3 sm:px-4 [&::-webkit-details-marker]:hidden">
                <span className="w-10 shrink-0 text-center text-lg font-semibold tabular-nums text-ink" data-merit-rank>
                  {row.tied ? <span className="text-xs font-medium text-ink-subtle">ร่วม </span> : null}
                  {row.rank}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">
                    {label?.name ?? "สมาชิก"}
                    {me ? <span className="ml-1 text-sm font-medium text-brand-700">(คุณ)</span> : null}
                  </span>
                  <span className="block text-sm text-ink-muted">
                    {label?.sub ? `${label.sub} · ` : ""}แข่ง {row.played} นัด
                    {row.bestPosition ? ` · ดีที่สุดอันดับ ${row.bestPosition}` : ""}
                    {bestOf > 0 && dropped ? ` · ตัดออก ${dropped} นัด` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-lg font-semibold tabular-nums text-brand-600" data-merit-total>{formatMeritPoints(row.total)}</span>
                  <span className="block text-xs text-ink-subtle">คะแนน</span>
                </span>
                <ChevronDown className="size-4 shrink-0 text-ink-subtle transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ul className="border-t border-line bg-canvas px-3 py-2 sm:px-4" data-merit-breakdown>
                {row.events.map((score) => {
                  const event = eventById.get(score.eventId);
                  return (
                    <li className="flex items-baseline justify-between gap-3 py-1.5 text-sm" key={score.eventId}>
                      <span className={`min-w-0 ${score.counted ? "text-ink" : "text-ink-subtle line-through"}`}>
                        <span className="font-medium">{event?.name ?? "การแข่ง"}</span>
                        <span className="text-ink-muted">
                          {" "}
                          · {event ? formatThaiDateShort(event.date) : ""} · {positionText(score.position, score.tied)}
                          {event && event.weight !== 1 ? ` · ${meritWeightLabels[String(event.weight)] ?? `x${event.weight}`}` : ""}
                        </span>
                      </span>
                      <span className={`shrink-0 tabular-nums ${score.counted ? "font-semibold text-ink" : "text-ink-subtle line-through"}`}>
                        {formatMeritPoints(score.points)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          </li>
        );
      })}
    </ol>
  );
}

/** Years to pick from: the ones with results plus this year, newest first. */
export function meritYears(years: number[], current: number) {
  return [...new Set([current, ...years])].sort((a, b) => b - a);
}
