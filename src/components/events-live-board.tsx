"use client";

import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useReducer, useState } from "react";

import { StatusBadge } from "@/components/ui/status-badge";
import { card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { type BoardMode, type BoardMoves, type BoardRow, type BoardView, type RankMove, ALL_KEY, boardMoves, clockText, pickSection } from "@/lib/scoring/board-view";
import { type HoleAverage, formatAverage } from "@/lib/scoring/hole-difficulty";
import type { StatusTone } from "@/lib/status";

const ASK_EVERY_SECONDS = 10;

type BoardState = { board: BoardView; failing: boolean; moves: BoardMoves };

/** null = the server could not be reached: what is on the screen stays. */
function nextState(state: BoardState, answer: { at: number; board: BoardView } | null): BoardState {
  if (!answer) return { ...state, failing: true };
  return { board: answer.board, failing: false, moves: boardMoves(state.board.sections, answer.board.sections, state.moves, answer.at) };
}

/**
 * The standings, asked again every ten seconds while somebody looks at them, and at once when the
 * page comes back to the front. An announced result is final, so phones stop there; the clubhouse
 * screen (`always`) goes on, because nobody reloads it when a corrected result is announced.
 */
export function useLiveBoard(eventId: string, first: BoardView, always = false) {
  const [state, take] = useReducer(nextState, { board: first, failing: false, moves: {} });
  const asking = always || state.board.mode !== "official";
  useEffect(() => {
    if (!asking) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(ask, ASK_EVERY_SECONDS * 1000);
    };
    async function ask() {
      if (running || document.visibilityState === "hidden") return;
      running = true;
      try {
        const response = await fetch(`/events/${eventId}/leaderboard/live`, { cache: "no-store", signal: stop.signal });
        if (!response.ok) throw new Error(String(response.status));
        take({ at: Date.now(), board: (await response.json()) as BoardView });
      } catch {
        if (!stop.signal.aborted) take(null);
      }
      running = false;
      if (!stop.signal.aborted) later();
    }
    const back = () => void ask();
    later();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      stop.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
    };
  }, [asking, eventId]);
  return state;
}

export const boardModes: Record<BoardMode, { label: string; tone: StatusTone }> = {
  hidden: { label: "ยังไม่ประกาศผล", tone: "info" },
  live: { label: "ผลสด ยังไม่เป็นทางการ", tone: "info" },
  official: { label: "ผลอย่างเป็นทางการ", tone: "success" },
  verified: { label: "ระหว่างแข่ง ผลยังไม่เป็นทางการ", tone: "info" },
};

/** "ขึ้น 2" for a minute after somebody moved. Arrow and number: the colour adds nothing by itself. */
export function MoveChip({ className = "text-xs", move }: { className?: string; move: RankMove | undefined }) {
  if (!move) return null;
  const up = move.by > 0;
  const Arrow = up ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center font-semibold tabular-nums ${up ? "text-success" : "text-ink-muted"} ${className}`} data-live-move={move.by}>
      <Arrow className="size-[1em]" aria-hidden="true" />
      <span className="sr-only">{up ? "ขึ้น" : "ลง"}</span>
      {Math.abs(move.by)}
      <span className="sr-only"> อันดับ</span>
    </span>
  );
}

/** The public leaderboard on a phone: a tab per division, standings that keep up by themselves. */
export function EventsLiveBoard({ eventId, first, section, search }: { eventId: string; first: BoardView; section: string; /** other parts of the address to keep, "bypass=admin" */ search: string }) {
  const { board, failing, moves } = useLiveBoard(eventId, first);
  const [key, setKey] = useState(section);
  const shown = pickSection(board.sections, key);
  const mode = boardModes[board.mode];
  const AwardsIcon = appIcons.awards;

  function hrefOf(value: string) {
    const query = new URLSearchParams(search);
    query.set("flight", value);
    return `/events/${eventId}/leaderboard?${query}`;
  }

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <StatusBadge tone={mode.tone}>{mode.label}</StatusBadge>
        <span className="text-sm text-ink-muted tabular-nums">
          ยืนยันสกอร์แล้ว {board.verifiedCount}/{board.playerCount} คน
        </span>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted tabular-nums" data-live-updated={board.computedAt}>
        {board.mode === "official" ? (
          `ประกาศผล ${formatThaiDateTime(board.publishedAt)}`
        ) : (
          <>
            <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
            {failing ? (
              <span className="font-medium text-warning" role="status">อัปเดตไม่ได้ตอนนี้ แสดงผลเมื่อ {clockText(board.computedAt)} จะลองใหม่เอง</span>
            ) : (
              `อัปเดตล่าสุด ${clockText(board.computedAt)} · อัปเดตเองทุก ${ASK_EVERY_SECONDS} วินาที`
            )}
          </>
        )}
      </p>

      {board.sections.length > 1 ? (
        <nav aria-label="แยกอันดับ" className="mt-4 flex gap-2 overflow-x-auto pb-1">
          {board.sections.map((item) => {
            const active = item.key === shown?.key;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`inline-flex h-11 shrink-0 items-center rounded-full px-4 text-base font-semibold transition ${
                  active ? "bg-brand-600 text-white" : "border border-line bg-white text-ink-muted hover:text-brand-600"
                }`}
                href={hrefOf(item.key)}
                key={item.key}
                onClick={(event) => {
                  // Everything is on the page already: no trip to the server, only a new address to share.
                  event.preventDefault();
                  setKey(item.key);
                  window.history.replaceState(null, "", hrefOf(item.key));
                }}
                prefetch={false}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <section aria-label={shown && shown.key !== ALL_KEY ? `อันดับ ${shown.label}` : "อันดับ"} className="mt-4 rounded-xl border border-line bg-white shadow-card">
        {board.mode === "hidden" ? (
          <p className="px-4 py-8 text-center text-base text-ink-muted" data-live-hidden>ผู้จัดปิดผลสดไว้ รอลุ้นตอนประกาศผล</p>
        ) : shown?.rows.length ? (
          <ol className="divide-y divide-line" data-live-board>
            {shown.rows.map((row) => <Row key={row.id} move={moves[shown.key]?.[row.id]} row={row} />)}
          </ol>
        ) : (
          <p className="px-4 py-8 text-center text-base text-ink-muted">
            {board.mode === "live" ? "ยังไม่มีผู้เล่นในรายการนี้" : "ยังไม่มีสกอร์ที่ยืนยันแล้ว อันดับจะขึ้นเมื่อยืนยันการ์ดใบแรก"}
          </p>
        )}
        {board.mode === "live" ? (
          <p className="border-t border-line px-4 py-3 text-sm text-ink-muted">
            ผลสดคิดจากสกอร์ที่กรอกระหว่างเล่น เทียบกันได้แม้เล่นไม่เท่ากัน ผลจริงคิดจากการ์ดที่ยืนยันแล้วเมื่อประกาศผล
          </p>
        ) : null}
      </section>

      {board.holes ? <HardestHoles holes={board.holes} href={board.mode === "live" ? null : `/events/${eventId}/stats`} /> : null}

      {board.prizes.length ? (
        <section aria-labelledby="prizes-title" className={`${card} mt-4`}>
          <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink" id="prizes-title">
            <AwardsIcon className="size-5 text-gold-700" aria-hidden="true" />
            รางวัล
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {board.prizes.map((prize) => (
              <li className="flex flex-wrap items-baseline justify-between gap-x-3 py-2" key={prize.id}>
                <span className="text-base text-ink-muted">{prize.title}</span>
                <span className="text-base font-semibold text-ink">{prize.winner}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Row({ move, row }: { move: RankMove | undefined; row: BoardRow }) {
  return (
    <li className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3" data-live-row={row.id}>
      <div className="text-center">
        <span
          className={`mx-auto flex size-11 items-center justify-center rounded-full text-h3 font-semibold tabular-nums ${
            row.rank === 1 ? "bg-gold-500 text-gold-ink" : "bg-canvas text-ink"
          }`}
        >
          <span className="sr-only">{row.rank ? "อันดับ " : "ยังไม่มีอันดับ"}</span>
          {row.rank ?? <span aria-hidden="true">–</span>}
        </span>
        <span className="flex flex-wrap justify-center gap-x-1 text-xs text-ink-muted">
          {row.tied ? <span>ร่วม</span> : null}
          <MoveChip move={move} />
        </span>
      </div>
      <div className="min-w-0">
        <p className="truncate text-h3 font-semibold text-ink">{row.name}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted tabular-nums">
          {row.progress === null ? null : row.confirmed ? (
            <StatusBadge kind="score" status="verified">{row.progress}</StatusBadge>
          ) : (
            <span data-live-progress>{row.progress}</span>
          )}
          {row.detail ? <span>{row.detail}</span> : null}
        </p>
      </div>
      <div className="text-right">
        <p className="text-kpi font-semibold tabular-nums text-ink" data-live-value>{row.value}</p>
        <p className="text-xs text-ink-muted">{row.valueLabel}</p>
      </div>
    </li>
  );
}

const HARDEST_SHOWN = 5;

/** How the field plays the course today, next to what the course prints. `href`: all 18 holes, once enough cards are confirmed. */
function HardestHoles({ holes, href }: { holes: HoleAverage[]; href: string | null }) {
  return (
    <section aria-labelledby="holes-title" className={`${card} mt-4`} data-hardest-holes>
      <h2 className="text-h2 font-semibold text-ink" id="holes-title">หลุมที่ยากที่สุดวันนี้</h2>
      <p className="mt-1 text-sm text-ink-muted">เฉลี่ยเทียบพาร์จากสกอร์ที่กรอกแล้ว เทียบกับลำดับความยาก (SI) ที่สนามกำหนด</p>
      <table className="mt-3 w-full text-base tabular-nums">
        <thead>
          <tr className="border-b border-line text-left text-sm text-ink-muted">
            <th className="py-2 font-medium" scope="col">หลุม</th>
            <th className="py-2 font-medium" scope="col">พาร์</th>
            <th className="py-2 text-right font-medium" scope="col">เฉลี่ยเทียบพาร์</th>
            <th className="py-2 text-right font-medium" scope="col">SI</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {holes.slice(0, HARDEST_SHOWN).map((hole) => (
            <tr key={hole.hole}>
              <th className="py-2 text-left font-semibold text-ink" scope="row">{hole.hole}</th>
              <td className="py-2 text-ink-muted">{hole.par}</td>
              <td className="py-2 text-right font-semibold text-ink">{formatAverage(hole.average)}</td>
              <td className="py-2 text-right text-ink-muted">{hole.strokeIndex}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {href ? (
        <Link className="mt-2 inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline-offset-4 hover:underline" href={href} prefetch={false}>
          ดูครบ 18 หลุม
        </Link>
      ) : null}
    </section>
  );
}
