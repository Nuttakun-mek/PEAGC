"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { type PlayerColumn, type PlayerRow, formatPerHole, sortPlayers } from "@/lib/scoring/analysis";

const columns: { key: PlayerColumn; label: string }[] = [
  { key: "rank", label: "อันดับ" },
  { key: "name", label: "ชื่อ" },
  { key: "total", label: "รวม" },
  { key: "front", label: "เก้าหลุมแรก" },
  { key: "back", label: "เก้าหลุมหลัง" },
  { key: "birdie", label: "เบอร์ดี้" },
  { key: "par3", label: "พาร์ 3" },
  { key: "par4", label: "พาร์ 4" },
  { key: "par5", label: "พาร์ 5" },
];

/** A phone has room for the place, the name and the total; the rest stands under the name. */
const onPhones: PlayerColumn[] = ["rank", "name", "total"];
const isAverage = (key: PlayerColumn) => key === "par3" || key === "par4" || key === "par5";
const shown = (row: PlayerRow, key: PlayerColumn) => (isAverage(key) ? formatPerHole(row[key] as number | null) : (row[key] ?? "–"));

/**
 * Everybody with a confirmed card. Each heading sorts in the browser, the best first (most birdies,
 * fewest strokes), and turns round on a second press; a name opens that player's round.
 */
export function PlayersTable({ playerHref, rows }: { /** Address of a player's round without the id at its end. */ playerHref: string; rows: PlayerRow[] }) {
  const [sort, setSort] = useState<{ column: PlayerColumn; descending: boolean }>({ column: "rank", descending: false });
  // One division on the page: its name is above the table already.
  const mixed = rows.some((row) => row.division !== rows[0].division);
  const sortBy = (column: PlayerColumn) => setSort({ column, descending: column === sort.column ? !sort.descending : column === "birdie" });

  return (
    <>
      <label className="flex items-center gap-3 border-b border-line px-4 pb-3 sm:hidden">
        <span className={`${fieldLabel} shrink-0`}>เรียงตาม</span>
        <select className={fieldInputClass("md", { margin: false })} onChange={(event) => sortBy(event.target.value as PlayerColumn)} value={sort.column}>
          {columns.map((column) => (
            <option key={column.key} value={column.key}>
              {column.label}
            </option>
          ))}
        </select>
      </label>
      <table className="w-full text-center text-sm tabular-nums">
        <caption className="sr-only">ผู้เล่นที่ยืนยันการ์ดแล้ว</caption>
        <thead>
          <tr className="border-b border-line bg-canvas text-xs text-ink-muted">
            {columns.map(({ key, label }) => {
              const active = sort.column === key;
              const Arrow = !active ? ChevronsUpDown : sort.descending ? ArrowDown : ArrowUp;
              return (
                <th
                  aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}
                  className={`p-0 font-medium ${onPhones.includes(key) ? "" : "max-sm:hidden"}`}
                  key={key}
                  scope="col"
                >
                  <button
                    className={`flex min-h-12 w-full items-center gap-1 px-2 transition hover:text-brand-600 ${key === "name" ? "" : "justify-center"} ${active ? "font-semibold text-ink" : ""}`}
                    onClick={() => sortBy(key)}
                    type="button"
                  >
                    {label}
                    <Arrow aria-hidden="true" className={`size-3 shrink-0 ${active ? "text-brand-600" : "text-ink-subtle"}`} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {sortPlayers(rows, sort.column, sort.descending).map((row) => (
            <tr data-player-row={row.id} key={row.id}>
              {columns.map(({ key }) =>
                key === "name" ? (
                  <th className="px-2 py-1.5 text-left font-normal" key={key} scope="row">
                    <Link className="group flex min-h-11 flex-col justify-center sm:min-h-0" href={`${playerHref}${row.id}`} prefetch={false}>
                      <span className="break-words font-semibold text-brand-600 group-hover:underline">{row.name}</span>
                      <span className="text-xs text-ink-subtle">{[mixed && row.division, row.teeName].filter(Boolean).join(" · ")}</span>
                      <span className="text-xs text-ink-muted sm:hidden">
                        แรก {row.front ?? "–"} · หลัง {row.back ?? "–"} · เบอร์ดี้ {row.birdie}
                      </span>
                      <span className="text-xs text-ink-muted sm:hidden">
                        พาร์ 3 / 4 / 5: {[row.par3, row.par4, row.par5].map(formatPerHole).join(" / ")}
                      </span>
                    </Link>
                  </th>
                ) : (
                  <td
                    className={`px-1 py-2 ${onPhones.includes(key) ? "" : "max-sm:hidden"} ${key === "rank" || key === "total" ? "font-semibold text-ink" : "text-ink-muted"}`}
                    key={key}
                  >
                    {shown(row, key)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
