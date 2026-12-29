import { Target, TrendingUp } from "lucide-react";

import {
  type Outcome,
  type PlayerRound,
  type RoundFigures,
  type RoundHole,
  formatMeanToPar,
  formatPerHole,
  outcomeLabels,
  outcomes,
  parTypes,
  roundNotes,
} from "@/lib/scoring/analysis";
import { formatToPar } from "@/lib/scoring/live";

// The pieces of a round against the average. The staff page shows one player or two side by side with
// them, the player's own page the same without other people's names.

export type NamedRound = PlayerRound & { name: string };

/** Colour follows the person: the first one blue, the one beside them gold. */
const tones = ["bg-peagc-blue", "bg-gold-700"];

const heading = "px-1 py-2 align-bottom text-xs font-medium text-ink-muted";

// ---------- strong and weak spots ----------

export function RoundNotes({ average, round }: { average: RoundFigures | null; round: PlayerRound }) {
  const { strong, weak } = roundNotes(round, average);
  const lists = [
    { empty: "", icon: TrendingUp, items: strong, title: "จุดแข็ง" },
    { empty: "ไม่มีหลุมที่เสียมากเป็นพิเศษ", icon: Target, items: weak, title: "จุดที่ควรฝึก" },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {lists.map(({ empty, icon: Icon, items, title }) => (
        <div key={title}>
          <h3 className="flex items-center gap-2 text-h3 font-semibold text-ink">
            <Icon aria-hidden="true" className="size-4 text-ink-subtle" />
            {title}
          </h3>
          {items.length ? (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-base text-ink marker:text-ink-subtle">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-base text-ink-muted">{empty}</p>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- the round in figures ----------

type Figure = { better?: "high" | "low"; label: string; of: (round: RoundFigures) => number | null; text: (value: number) => string };

/** Whole numbers of one player, one decimal for an average. */
const plain = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
const betterOutcome: Partial<Record<Outcome, "high" | "low">> = { birdie: "high", double: "low", par: "high" };

const figures: Figure[] = [
  { better: "low", label: "รวม", of: (round) => round.total, text: plain },
  { better: "low", label: "เทียบพาร์", of: (round) => round.toPar, text: (value) => (Number.isInteger(value) ? formatToPar(value) : formatMeanToPar(value)) },
  { better: "low", label: "เก้าหลุมแรก", of: (round) => round.front, text: plain },
  { better: "low", label: "เก้าหลุมหลัง", of: (round) => round.back, text: plain },
  ...parTypes.map((par): Figure => ({ better: "low", label: `พาร์ ${par} เฉลี่ยต่อหลุม`, of: (round) => round.byPar[par], text: formatPerHole })),
  ...outcomes.map((key): Figure => ({ better: betterOutcome[key], label: outcomeLabels[key], of: (round) => round.outcomes[key], text: plain })),
];

/** One player or two next to the average; of two players the better figure is bold. */
export function FiguresTable({ average, rounds }: { average: RoundFigures | null; rounds: NamedRound[] }) {
  return (
    <table className="w-full table-fixed text-right text-sm tabular-nums">
      <caption className="sr-only">ตัวเลขของรอบนี้ เทียบกับค่าเฉลี่ย</caption>
      <thead className="border-b border-line">
        <tr>
          <td className="w-2/5 sm:w-1/3" />
          {rounds.map((round, index) => (
            <th className={`${heading} break-words`} key={index} scope="col">{round.name}</th>
          ))}
          {average ? <th className={heading} scope="col">ค่าเฉลี่ย</th> : null}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {figures.map(({ better, label, of, text }) => {
          const values = rounds.map(of);
          const [first, second] = values;
          const best = better && first !== null && second !== null && first !== undefined && second !== undefined && first !== second
            ? (better === "low" ? Math.min : Math.max)(first, second)
            : null;
          const mean = average ? of(average) : null;
          return (
            <tr key={label}>
              <th className="py-2 text-left font-normal text-ink-muted" scope="row">{label}</th>
              {values.map((value, index) => (
                <td className={`px-1 ${rounds.length === 1 || (best !== null && value === best) ? "font-semibold text-ink" : "text-ink-muted"}`} key={index}>
                  {value === null ? "–" : text(value)}
                  {best !== null && value === best ? <span className="sr-only"> ดีกว่า</span> : null}
                </td>
              ))}
              {average ? <td className="px-1 text-ink-muted">{mean === null ? "–" : text(mean)}</td> : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------- hole by hole against the average ----------

/** "ดีกว่า 0.80": in words, because a plus means worse everywhere else on a golf card. */
function gainWords(gain: number, than = "") {
  if (gain === 0) return `เท่า${than || "กัน"}`;
  return `${gain > 0 ? "ดีกว่า" : "แย่กว่า"}${than} ${Math.abs(gain).toFixed(2)}`;
}

function readout({ gain, over, pickedUp }: RoundHole) {
  if (pickedUp) return "เก็บลูก";
  if (over === null) return "ไม่มีสกอร์";
  return gain === null ? "ไม่มีค่าเฉลี่ยให้เทียบ" : gainWords(gain, "เฉลี่ย");
}

/** Each hole up (better than the average) or down (worse); null when there is nobody to compare with. */
export function GainChart({ rounds }: { rounds: NamedRound[] }) {
  const gains = rounds.flatMap((round) => round.holes.flatMap(({ gain }) => (gain === null ? [] : [gain])));
  if (!gains.length) return null;
  // At least one stroke each way, so a small difference looks small.
  const high = Math.max(1, ...gains);
  const low = Math.min(-1, ...gains);
  const percent = (strokes: number) => `${(strokes / (high - low)) * 100}%`;
  const lines = Array.from({ length: Math.floor(high) - Math.ceil(low) + 1 }, (_, i) => Math.floor(high) - i);
  // One player: the best and the worst hole carry their number. Two: the table has them.
  const labelled = rounds.length === 1 ? [rounds[0].best[0]?.hole, rounds[0].worst[0]?.hole] : [];

  return (
    <figure aria-labelledby="gain-title" className="min-w-0">
      <figcaption>
        <h3 className="text-h3 font-semibold text-ink" id="gain-title">แต่ละหลุมเทียบค่าเฉลี่ย</h3>
        <span className="block text-sm text-ink-muted">แท่งขึ้น = ใช้สโตรกน้อยกว่าค่าเฉลี่ย แท่งลง = ใช้มากกว่า</span>
      </figcaption>
      {rounds.length > 1 ? (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
          {rounds.map((round, index) => (
            <li className="inline-flex items-center gap-1.5" key={index}>
              <span aria-hidden="true" className={`size-3 rounded-sm ${tones[index]}`} />
              {round.name}
            </li>
          ))}
        </ul>
      ) : null}
      {/* 11px digits: a phone has 15px for each hole. */}
      <div className="mt-2 pl-4 text-[0.6875rem] leading-none tabular-nums text-ink-subtle">
        <div className="relative my-6 h-40">
          {lines.map((strokes) => (
            <span aria-hidden="true" className={`absolute inset-x-0 h-px ${strokes === 0 ? "bg-ink-subtle/60" : "bg-line"}`} key={strokes} style={{ top: percent(high - strokes) }}>
              <span className="absolute -left-4 -translate-y-1/2">{Math.abs(strokes)}</span>
            </span>
          ))}
          <div className="absolute inset-0 grid grid-cols-18">
            {rounds[0].holes.map(({ hole, par, strokeIndex }, i) => (
              <div
                aria-label={`หลุม ${hole}: ${rounds.map((round) => `${round.name} ${readout(round.holes[i])}`).join(", ")}`}
                className="group relative flex justify-center gap-0.5 rounded px-px outline-none hover:bg-ink/5 focus:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand-600"
                data-gain-hole={hole}
                key={hole}
                role="img"
                tabIndex={0}
              >
                {rounds.map((round, index) => {
                  const { gain, pickedUp } = round.holes[i];
                  return (
                    <span aria-hidden="true" className="relative w-full max-w-3" key={index}>
                      {pickedUp ? (
                        <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white font-semibold text-ink" style={{ top: percent(high) }}>X</span>
                      ) : null}
                      {gain ? (
                        <span
                          className={`absolute inset-x-0 ${gain > 0 ? "rounded-t" : "rounded-b"} ${tones[index]}`}
                          style={{ height: percent(Math.abs(gain)), top: percent(high - Math.max(0, gain)) }}
                        >
                          {labelled.includes(hole) ? (
                            <span className={`absolute left-1/2 -translate-x-1/2 text-xs font-semibold leading-none text-ink ${gain > 0 ? "bottom-full mb-1" : "top-full mt-1"}`}>
                              {Math.abs(gain).toFixed(1)}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-0 z-10 hidden w-40 rounded-lg border border-line bg-white p-3 text-sm shadow-card group-hover:block group-focus:block ${i < 9 ? "left-full ml-1" : "right-full mr-1"}`}
                >
                  <span className="block text-xs text-ink-subtle">
                    หลุม {hole} · พาร์ {par} · SI {strokeIndex}
                  </span>
                  {rounds.map((round, index) => (
                    <span className="mt-1 block text-ink-muted" key={index}>
                      <span className="block font-semibold text-ink">
                        {round.name}
                        {round.holes[i].strokes ? ` ${round.holes[i].strokes} สโตรก` : ""}
                      </span>
                      {readout(round.holes[i])}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div aria-hidden="true" className="grid grid-cols-18 text-center">
          {rounds[0].holes.map(({ hole }) => (
            <span key={hole}>{hole}</span>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** The card itself, with the average beside it. */
export function RoundHolesTable({ rounds }: { rounds: NamedRound[] }) {
  const compared = rounds[0].holes.some((hole) => hole.average !== null);
  return (
    <table className="w-full text-center text-sm tabular-nums">
      <caption className="sr-only">สกอร์ทุกหลุม</caption>
      <thead className="border-b border-line">
        <tr>
          <th className={heading} scope="col">หลุม</th>
          <th className={heading} scope="col">พาร์</th>
          <th className={heading} scope="col">SI</th>
          {rounds.map((round, index) => (
            <th className={`${heading} break-words`} key={index} scope="col">{rounds.length > 1 ? round.name : "สโตรก"}</th>
          ))}
          {compared ? <th className={heading} scope="col">ค่าเฉลี่ย</th> : null}
          {compared && rounds.length === 1 ? <th className={heading} scope="col">เทียบค่าเฉลี่ย</th> : null}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rounds[0].holes.map(({ average, hole, par, strokeIndex }, i) => {
          const own = rounds.map((round) => round.holes[i]);
          const overs = own.flatMap(({ over }) => (over === null ? [] : [over]));
          const differ = overs.length === 2 && overs[0] !== overs[1];
          return (
            <tr data-round-hole={hole} key={hole}>
              <th className="py-1.5 font-semibold text-ink" scope="row">{hole}</th>
              <td className="text-ink-muted">{par}</td>
              <td className="text-ink-muted">{strokeIndex}</td>
              {own.map(({ over, pickedUp, strokes }, index) => (
                <td className={rounds.length === 1 || (differ && over === Math.min(...overs)) ? "font-semibold text-ink" : "text-ink-muted"} key={index}>
                  {strokes ?? (pickedUp ? "X" : "–")}
                  {over === null ? null : <span className="ml-1 font-normal text-ink-subtle">({formatToPar(over)})</span>}
                </td>
              ))}
              {compared ? <td className="text-ink-muted">{formatPerHole(average)}</td> : null}
              {compared && rounds.length === 1 ? (
                <td className="text-ink-muted">{own[0].gain === null ? "–" : gainWords(own[0].gain)}</td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
