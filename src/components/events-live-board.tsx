import { StatusBadge } from "@/components/ui/status-badge";
import { formatHandicap } from "@/lib/scoring/handicap";
import { type LiveMetric, type LiveRow, formatLiveValue, liveMetricLabels, liveProgress } from "@/lib/scoring/live";

/**
 * Live standings list (public leaderboard, while groups keep their own score). Rank, name, where
 * the player is in the round and the ranked figure. Text only: no colour carries meaning alone.
 */
export function EventsLiveBoard({ flightView, metric, rows }: { flightView: boolean; metric: LiveMetric; rows: LiveRow[] }) {
  if (!rows.length) {
    return <p className="px-4 py-8 text-center text-base text-ink-muted">ยังไม่มีผู้เล่นในรายการนี้</p>;
  }
  return (
    <ol className="divide-y divide-line" data-live-board>
      {rows.map((row) => {
        const rank = flightView ? row.flightRank : row.rank;
        const parts = [
          !flightView && row.flight ? `ไฟลท์ ${row.flight}` : null,
          row.teeName,
          metric === "net_to_par" && row.handicapIndex !== null ? `แต้มต่อ (HC) ${formatHandicap(row.handicapIndex)}` : null,
        ].filter(Boolean);
        return (
          <li className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5" data-live-row={row.id} key={row.id}>
            <span
              className={`flex size-11 items-center justify-center rounded-full text-h3 font-semibold tabular-nums ${
                rank === 1 ? "bg-gold-500 text-gold-ink" : "bg-canvas text-ink"
              }`}
            >
              {rank ?? "–"}
              <span className="sr-only">{rank ? ` อันดับ ${rank}` : " ยังไม่มีอันดับ"}</span>
            </span>
            <div className="min-w-0">
              <p className="truncate text-h3 font-semibold text-ink">{row.name}</p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted tabular-nums">
                {row.state === "verified" ? (
                  <StatusBadge kind="score" status="verified">ยืนยันแล้ว</StatusBadge>
                ) : (
                  <span data-live-progress>{liveProgress(row)}</span>
                )}
                {parts.length ? <span>{parts.join(" · ")}</span> : null}
              </p>
            </div>
            <div className="text-right">
              <p className="text-kpi font-semibold tabular-nums text-ink" data-live-value>
                {row.noReturn ? "–" : formatLiveValue(metric, row.value)}
              </p>
              <p className="text-xs text-ink-subtle">{row.noReturn ? "ไม่มีสกอร์รวม" : liveMetricLabels[metric]}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
