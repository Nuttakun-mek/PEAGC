import { FiguresTable, GainChart, type NamedRound, RoundHolesTable, RoundNotes } from "@/components/score-analysis-round";
import { FilterSelect } from "@/components/ui/filter-select";
import { card } from "@/components/ui/styles";
import { type AnalysisCard, type PlayerRow, analyseHoles, analyseRound, averageRound, compareRounds } from "@/lib/scoring/analysis";
import type { CompetitionRules } from "@/lib/scoring/engine";

/** "อันดับ 2 · ชาย · ทีแดง" */
const standing = (row: PlayerRow) => [row.rank ? `อันดับ ${row.rank}` : "ยังไม่มีอันดับ", row.division, row.teeName].filter(Boolean).join(" · ");

/**
 * One player's round against the average of their division, and beside it, when staff pick one, a
 * second player of the same division.
 */
export function PlayerRoundView({ field, other, players, rules }: {
  /** The confirmed cards of the division, the players' own among them. */
  field: AnalysisCard[];
  other?: PlayerRow;
  /** Everybody in the division; the first one is shown. */
  players: [PlayerRow, ...PlayerRow[]];
  rules: CompetitionRules;
}) {
  const [player, ...rest] = players;
  const holes = analyseHoles(rules, field);
  const average = averageRound(rules, field);
  const shown = other ? [player, other] : [player];
  const rounds = shown.map(({ id, name }): NamedRound => ({ ...analyseRound(rules, field.find((entry) => entry.id === id)!, holes), name }));
  const duel = other ? compareRounds(rounds[0], rounds[1]) : null;

  return (
    <section aria-labelledby="round-title" className={`${card} mt-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-h2 font-semibold text-ink" id="round-title">
            {player.name}
            {other ? <span className="font-normal text-ink-muted"> เทียบกับ </span> : null}
            {other?.name}
          </h2>
          {shown.map((row) => (
            <p className="text-sm text-ink-muted" key={row.id}>
              {other ? `${row.name}: ` : ""}
              {standing(row)}
            </p>
          ))}
        </div>
        {rest.length ? (
          <FilterSelect
            allLabel="เทียบกับผู้เล่นอีกคน"
            label="เทียบกับผู้เล่นอีกคน"
            name="with"
            options={rest.map((row) => ({ label: [row.rank, row.name, row.total === null ? "" : `(${row.total})`].filter(Boolean).join(" "), value: row.id }))}
            value={other?.id ?? ""}
          />
        ) : null}
      </div>
      {duel && other ? (
        <p className="mt-3 text-base text-ink" data-duel>
          {player.name} ดีกว่า {duel.better} หลุม · เท่ากัน {duel.level} หลุม · {other.name} ดีกว่า {duel.worse} หลุม
        </p>
      ) : null}
      {average ? null : <p className="mt-3 text-sm text-ink-muted">มีการ์ดที่ยืนยันแล้วใบเดียว ยังไม่มีค่าเฉลี่ยให้เทียบ</p>}

      <div className="mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <FiguresTable average={average} rounds={rounds} />
        <div className="grid min-w-0 gap-6">
          {rounds.map((round, index) => (
            <div data-notes={index} key={index}>
              {other ? <p className="mb-2 border-b border-line pb-1 text-base font-semibold text-ink">{round.name}</p> : null}
              <RoundNotes average={average} round={round} />
            </div>
          ))}
          <GainChart rounds={rounds} />
        </div>
      </div>
      <div className="mt-6 max-w-3xl">
        <h3 className="text-h3 font-semibold text-ink">สกอร์ทุกหลุม</h3>
        <RoundHolesTable rounds={rounds} />
      </div>
    </section>
  );
}
