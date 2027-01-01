import type { CardHoles } from "@/lib/scoring/group-card";

const nines = [
  { from: 0, label: "OUT" },
  { from: 9, label: "IN" },
];

/** Strokes of the holes from `from` up to `to`; null while one of them has no number. */
function total(card: CardHoles, from: number, to: number) {
  const part = card.strokes.slice(from, to);
  return part.every((value) => value !== null) ? part.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
}

const sum = (values: number[]) => values.reduce((all, value) => all + value, 0);

/** One player's 18 holes the way a paper card shows them: two rows of nine that fit a phone. */
export function ScoreCardTable({ card, name, pars }: { card: CardHoles; name: string; pars: number[] }) {
  return (
    <div className="grid gap-2">
      {nines.map(({ from, label }) => (
        <table className="w-full table-fixed text-center text-sm tabular-nums" key={label}>
          <caption className="sr-only">
            สกอร์ของ {name} หลุม {from + 1}-{from + 9}
          </caption>
          <thead>
            <tr className="text-xs text-ink-muted">
              <th className="w-12 py-1 text-left font-medium" scope="col">หลุม</th>
              {pars.slice(from, from + 9).map((_, i) => (
                <th className="font-medium" key={i} scope="col">{from + i + 1}</th>
              ))}
              <th className="w-10 font-medium" scope="col">{label}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="text-xs text-ink-muted">
              <th className="py-1 text-left font-medium" scope="row">พาร์</th>
              {pars.slice(from, from + 9).map((par, i) => <td key={i}>{par}</td>)}
              <td>{sum(pars.slice(from, from + 9))}</td>
            </tr>
            <tr className="font-semibold text-ink">
              <th className="py-1 text-left text-xs font-medium text-ink-muted" scope="row">สกอร์</th>
              {pars.slice(from, from + 9).map((_, i) => (
                <td key={i}>{card.strokes[from + i] ?? (card.pickups[from + i] ? "X" : "·")}</td>
              ))}
              <td>{total(card, from, from + 9) ?? "–"}</td>
            </tr>
          </tbody>
        </table>
      ))}
      <p className="text-right text-sm text-ink-muted">
        รวม <span className="text-base font-semibold tabular-nums text-ink">{total(card, 0, 18) ?? "–"}</span> · พาร์{" "}
        <span className="tabular-nums">{sum(pars)}</span>
      </p>
    </div>
  );
}
