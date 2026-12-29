"use client";

import { useEffect, useState } from "react";

import { MoveChip, boardModes, useLiveBoard } from "@/components/events-live-board";
import { type BoardView, clockText, screenPages } from "@/lib/scoring/board-view";

const ROWS_PER_PAGE = 8;
const PAGE_SECONDS = 12;

/** A laptop on the clubhouse TV must not fall asleep during the round. */
function useAwake() {
  useEffect(() => {
    const hold = () => {
      if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => undefined);
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => document.removeEventListener("visibilitychange", hold);
  }, []);
}

/**
 * ?view=screen: the leaderboard for a TV in the clubhouse. Sizes follow the height of the screen;
 * it turns its own pages, one division after the other, and needs nobody at the controls.
 */
export function EventsScoreScreen({ eventId, first, name, qr }: { eventId: string; first: BoardView; name: string; /** the way to the same board on a phone */ qr: React.ReactNode }) {
  const { board, failing, moves } = useLiveBoard(eventId, first, true);
  const [turn, setTurn] = useState(0);
  useAwake();
  useEffect(() => {
    const timer = window.setInterval(() => setTurn((value) => value + 1), PAGE_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const pages = screenPages(board.sections, ROWS_PER_PAGE);
  const page = pages.length ? pages[turn % pages.length] : null;
  const several = pages.some((item) => item.key !== pages[0].key);

  return (
    <main className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas text-ink" data-live-screen={page?.key ?? board.mode}>
      <header className="flex h-[19vh] shrink-0 items-center justify-between gap-[3vh] border-b border-line bg-white px-[4vh]">
        <div className="min-w-0">
          <p className="truncate text-[3.2vh] font-semibold leading-tight text-ink">{name}</p>
          <h1 className="truncate text-[6.4vh] font-semibold leading-tight text-brand-600">
            {several && page ? page.label : "ตารางคะแนน"}
            {page && page.pages > 1 ? (
              <span className="ml-[2vh] text-[3.2vh] font-normal text-ink-muted tabular-nums">
                หน้า {page.page}/{page.pages}
              </span>
            ) : null}
          </h1>
          <p className="text-[2.4vh] leading-tight text-ink-muted tabular-nums">
            {boardModes[board.mode].label} · {failing ? "อัปเดตไม่ได้ กำลังลองใหม่ ผลเมื่อ" : "อัปเดตล่าสุด"} {clockText(board.computedAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-[2vh] text-right text-[2.4vh] leading-tight text-ink-muted">
          <span>สแกน<br />ดูบนมือถือ</span>
          {qr}
        </div>
      </header>
      {page?.rows.length ? (
        <ol className="grid flex-1 content-start px-[4vh] py-[1vh]">
          {page.rows.map((row) => (
            <li className="grid h-[9.6vh] grid-cols-[16vh_minmax(0,1fr)_auto] items-center gap-[2vh] border-b border-line" data-live-row={row.id} key={row.id}>
              <span className="flex items-baseline gap-[1vh] text-[5vh] font-semibold tabular-nums">
                {row.rank ?? "–"}
                {row.tied ? <span className="text-[2.4vh] font-normal text-ink-muted">ร่วม</span> : null}
                <MoveChip className="text-[2.8vh]" move={moves[page.key]?.[row.id]} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[4.6vh] font-semibold leading-tight">{row.name}</span>
                <span className="block truncate text-[2.4vh] leading-tight text-ink-muted tabular-nums">{[row.progress, row.detail].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="text-right text-[6vh] font-semibold leading-none tabular-nums" data-live-value>{row.value}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="flex flex-1 items-center justify-center px-[8vh] text-center text-[5vh] text-ink-muted">
          {board.mode === "hidden" ? "ผู้จัดปิดผลสดไว้ รอลุ้นตอนประกาศผล" : "อันดับจะขึ้นเมื่อมีสกอร์แรก"}
        </p>
      )}
    </main>
  );
}
