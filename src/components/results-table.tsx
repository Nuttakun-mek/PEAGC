"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useState } from "react";

import { type ResultsColumn, type ResultsRow, sortResults } from "@/lib/events/results-format";

const columns: { key: ResultsColumn; label: string; short?: string; width: string }[] = [
  { key: "rank", label: "อันดับ", width: "w-12 sm:w-20" },
  { key: "name", label: "ชื่อ", width: "" },
  { key: "groupNo", label: "ก๊วน", width: "w-10 sm:w-20" },
  { key: "front", label: "เก้าหลุมแรก", short: "แรก", width: "w-10 sm:w-28" },
  { key: "back", label: "เก้าหลุมหลัง", short: "หลัง", width: "w-10 sm:w-28" },
  { key: "total", label: "รวม", width: "w-11 sm:w-20" },
];

/**
 * Results of one division: every heading sorts the table in the browser, a second press turns it
 * round. It opens in the official order, and the official place stays in the first column.
 */
export function ResultsTable({ label, rows, scoreLabel }: { label: string; rows: ResultsRow[]; /** Extra column when the ranking counts something else than the total, e.g. "สุทธิ". */ scoreLabel?: string }) {
  const [sort, setSort] = useState<{ column: ResultsColumn; descending: boolean }>({ column: "rank", descending: false });
  const shown = scoreLabel ? [...columns, { key: "score" as const, label: scoreLabel, short: undefined, width: "w-12 sm:w-24" }] : columns;

  return (
    <table className="w-full table-fixed text-sm sm:text-base">
      <caption className="sr-only">{label}</caption>
      <thead>
        <tr className="border-b border-line bg-canvas text-xs text-ink-muted sm:text-sm">
          {shown.map((column) => {
            const active = sort.column === column.key;
            const Arrow = !active ? ChevronsUpDown : sort.descending ? ArrowDown : ArrowUp;
            return (
              <th aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined} className={`${column.width} p-0 font-medium`} key={column.key} scope="col">
                <button
                  className={`flex min-h-12 w-full flex-col items-center justify-center gap-0.5 transition hover:text-brand-600 sm:flex-row sm:gap-1 ${column.key === "name" ? "pl-2 max-sm:items-start sm:justify-start" : ""} ${active ? "font-semibold text-ink" : ""}`}
                  onClick={() => setSort({ column: column.key, descending: active && !sort.descending })}
                  type="button"
                >
                  {column.short ? (
                    <>
                      <span aria-hidden="true" className="sm:hidden">{column.short}</span>
                      <span className="max-sm:sr-only">{column.label}</span>
                    </>
                  ) : (
                    column.label
                  )}
                  <Arrow aria-hidden="true" className={`size-3 shrink-0 ${active ? "text-brand-600" : "text-ink-subtle"}`} />
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody className="divide-y divide-line tabular-nums">
        {sortResults(rows, sort.column, sort.descending).map((row) => (
          <tr data-results-row key={row.order}>
            {shown.map((column) =>
              column.key === "name" ? (
                <th className="break-words px-2 py-3 text-left font-medium text-ink" key={column.key} scope="row">
                  {row.name}
                </th>
              ) : (
                <td className={`py-3 text-center ${column.key === "rank" || column.key === (scoreLabel ? "score" : "total") ? "font-semibold text-ink" : "text-ink-muted"}`} key={column.key}>
                  {row[column.key] ?? "–"}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
