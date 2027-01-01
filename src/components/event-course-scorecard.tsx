type HoleValues = (number | null)[];

const sum = (values: HoleValues) => values.reduce<number>((total, value) => total + (value ?? 0), 0);

/**
 * Par, SI and yards of one tee the way a scorecard prints them, as two blocks of nine that fit a
 * phone side by side. The three hardest holes are marked and named below.
 */
export function EventCourseScorecard({ pars, strokeIndex, yards }: { pars: HoleValues; strokeIndex: HoleValues; yards?: HoleValues | null }) {
  const distances = yards?.some((value) => value !== null) ? yards : null;
  const hardest = [1, 2, 3].flatMap((rank) => {
    const hole = strokeIndex.indexOf(rank) + 1;
    return hole ? [`หลุม ${hole} (SI ${rank})`] : [];
  });
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 9].map((from) => (
          <table className="w-full table-fixed text-center text-sm tabular-nums text-ink" key={from}>
            <caption className="sr-only">{from ? "หลุม 10-18" : "หลุม 1-9"}</caption>
            <thead>
              <tr className="border-b border-line bg-canvas text-xs text-ink-muted">
                <th className="py-1.5 font-medium" scope="col">หลุม</th>
                <th className="py-1.5 font-medium" scope="col">พาร์</th>
                <th className="py-1.5 font-medium" scope="col">SI</th>
                {distances ? <th className="py-1.5 font-medium" scope="col">หลา</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {Array.from({ length: 9 }, (_, i) => from + i).map((index) => {
                const si = strokeIndex[index] ?? null;
                return (
                  <tr key={index}>
                    <th className="h-9 font-normal text-ink-muted" scope="row">{index + 1}</th>
                    <td className="font-semibold">{pars[index] ?? "–"}</td>
                    <td>{si !== null && si <= 3 ? <span className="inline-flex size-7 items-center justify-center rounded-full bg-gold-500 font-semibold text-gold-ink">{si}</span> : (si ?? "–")}</td>
                    {distances ? <td className="text-ink-muted">{distances[index] ?? "–"}</td> : null}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-canvas font-semibold">
                <th className="py-1.5 text-xs" scope="row">{from ? "หลัง" : "แรก"}</th>
                <td>{sum(pars.slice(from, from + 9))}</td>
                <td />
                {distances ? <td>{sum(distances.slice(from, from + 9)).toLocaleString("th-TH")}</td> : null}
              </tr>
            </tfoot>
          </table>
        ))}
      </div>
      <p className="mt-2 text-sm text-ink-muted">
        พาร์รวม <span className="font-semibold tabular-nums text-ink">{sum(pars)}</span>
        {distances ? <> · ระยะรวม <span className="font-semibold tabular-nums text-ink">{sum(distances).toLocaleString("th-TH")}</span> หลา</> : null}
      </p>
      {hardest.length ? <p className="text-sm text-ink-muted">ยากที่สุด {hardest.join(", ")}</p> : null}
    </div>
  );
}
