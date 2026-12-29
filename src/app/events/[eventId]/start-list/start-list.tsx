"use client";

import { useState } from "react";

import { EventsPrintButton } from "@/components/events-print-button";
import { fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiTime } from "@/lib/display";
import { type StartGroup, matchesShortName } from "@/lib/events/start-list-view";

/** All groups in playing order; "หาชื่อของฉัน" leaves only the groups with that name. */
export function StartList({ groups }: { groups: StartGroup[] }) {
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const found = (name: string) => searching && matchesShortName(name, query);
  const shown = searching ? groups.filter((group) => group.players.some((player) => found(player.name))) : groups;
  const players = groups.reduce((sum, group) => sum + group.players.length, 0);

  return (
    <>
      <div className="mt-4 flex items-end gap-2 print:hidden">
        <label className="min-w-0 flex-1">
          <span className={fieldLabel}>หาชื่อของฉัน</span>
          <input autoComplete="off" className={fieldInputClass("lg")} onChange={(event) => setQuery(event.target.value)} placeholder="พิมพ์ชื่อ หรือชื่อเล่น" type="search" value={query} />
        </label>
        <div className="hidden pb-1 sm:block">
          <EventsPrintButton />
        </div>
      </div>
      <p aria-live="polite" className="mt-2 text-sm tabular-nums text-ink-muted">
        {!searching
          ? `${groups.length} ก๊วน ผู้เล่น ${players} คน แสดงชื่อต้นกับอักษรแรกของนามสกุล`
          : shown.length
            ? `พบใน ${shown.length} ก๊วน`
            : "ไม่พบชื่อนี้ ลองพิมพ์เฉพาะชื่อต้น ถ้ายังไม่พบติดต่อเจ้าหน้าที่ชมรม"}
      </p>
      <ol className="mt-3 grid gap-3 sm:grid-cols-2 print:grid-cols-3 print:gap-2">
        {shown.map((group) => (
          <li className="min-w-0 break-inside-avoid rounded-xl border border-line bg-white p-4 shadow-card print:p-2 print:shadow-none" data-start-group={group.no} key={group.no}>
            <h2 className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-h2 font-semibold tabular-nums text-ink">{formatThaiTime(group.teeTime, "รอแจ้งเวลา")}</span>
              <span className="text-base font-medium tabular-nums text-ink-muted">
                ก๊วน {group.no} · เริ่มหลุม {group.startHole}
              </span>
            </h2>
            <ul className="mt-2 grid gap-1 text-base text-ink">
              {group.players.map((player, index) => (
                <li className="break-words" key={index}>
                  {found(player.name) ? <mark className="rounded bg-brand-50 px-1 font-semibold text-ink">{player.name}</mark> : player.name}
                  {player.division ? <span className="text-sm text-ink-muted"> · {player.division}</span> : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </>
  );
}
