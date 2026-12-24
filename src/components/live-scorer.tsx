"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";

import { buttonClass } from "@/components/ui/styles";
import type { LiveSaveStatus } from "@/app/member/scoring/actions";
import { HOLES } from "@/lib/scoring/engine";
import { type LiveMetric, formatLiveValue, holeOrder, liveMetricLabels } from "@/lib/scoring/live";

export type LiveScorerCard = {
  /** The latest handed-in (or staff-entered) card, if any. */
  entryId: string | null;
  /** The working card is that card: nothing changed since it was handed in. */
  handedIn: boolean;
  markerConfirmed: boolean;
  playerConfirmed: boolean;
};

export type LiveScorerPlayer = {
  card: LiveScorerCard;
  /** A guest (no member account): staff confirm the player step for them. */
  guest: boolean;
  isMe: boolean;
  /** Verified: the card is final, no more changes here. */
  locked: boolean;
  name: string;
  pars: number[];
  pickups: boolean[];
  /** Strokes received per hole (net formats), for the small "ได้ 1 สโตรก" hint. */
  received: number[];
  registrationId: string;
  strokeIndex: number[];
  strokes: (number | null)[];
};

type Cell = { pickup: boolean; strokes: number | null };
type SaveFn = (input: { hole: number; pickup: boolean; registrationId: string; strokes: number | null }) => Promise<{ status: LiveSaveStatus }>;

const refusals: Partial<Record<LiveSaveStatus, string>> = {
  closed: "การแข่งปิดรับสกอร์จากก๊วนแล้ว",
  locked: "การ์ดนี้ยืนยันแล้ว แก้จากหน้านี้ไม่ได้",
  "not-allowed": "คุณไม่ได้อยู่ในก๊วนนี้",
  "not-found": "ไม่พบผู้เล่นคนนี้ในการแข่ง",
  "signed-out": "หมดเวลาเข้าสู่ระบบ เข้าสู่ระบบใหม่แล้วกรอกต่อ",
};

const key = (registrationId: string, hole: number) => `${registrationId}:${hole}`;

/**
 * Hole-by-hole score entry for one pairing group on a phone. Each change is saved on its own
 * (one hole of one player) a moment after the last tap. Changes not yet saved are kept on the phone
 * and sent again when the signal comes back, so a weak signal on the course loses nothing.
 */
export function LiveScorer({
  confirmAction,
  eventId,
  metric,
  onSave,
  players,
  startHole,
  submitAction,
}: {
  confirmAction: (formData: FormData) => Promise<void>;
  eventId: string;
  metric: LiveMetric;
  onSave: SaveFn;
  players: LiveScorerPlayer[];
  startHole: number | null;
  submitAction: (formData: FormData) => Promise<void>;
}) {
  const storageKey = `peagc-live:${eventId}`;
  const order = useMemo(() => holeOrder(startHole), [startHole]);
  const [cells, setCells] = useState<Record<string, Cell>>(() => {
    const initial: Record<string, Cell> = {};
    for (const player of players) {
      for (let i = 0; i < HOLES; i += 1) {
        initial[key(player.registrationId, i + 1)] = { pickup: Boolean(player.pickups[i]), strokes: player.strokes[i] ?? null };
      }
    }
    return initial;
  });
  const [pending, setPending] = useState<Record<string, Cell>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  /** Players changed on this phone since the page loaded: their handed-in card is out of date. */
  const [edited, setEdited] = useState<Set<string>>(() => new Set());
  const pendingRef = useRef(pending);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushing = useRef(false);

  const firstOpen = useMemo(() => {
    const open = order.find((index) => players.some((player) => !player.locked && player.strokes[index] === null && !player.pickups[index]));
    return open ?? order[0];
  }, [order, players]);
  const [hole, setHole] = useState(firstOpen + 1);

  // Mirror what is waiting into the phone's storage (after the restore below has read it).
  const restored = useRef(false);
  useEffect(() => {
    pendingRef.current = pending;
    if (!restored.current) return;
    if (Object.keys(pending).length) window.localStorage.setItem(storageKey, JSON.stringify(pending));
    else window.localStorage.removeItem(storageKey);
  }, [pending, storageKey]);

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    setSaving(true);
    try {
      for (const [name, cell] of Object.entries(pendingRef.current)) {
        const [registrationId, holeText] = name.split(":");
        let status: LiveSaveStatus;
        try {
          ({ status } = await onSave({ hole: Number(holeText), pickup: cell.pickup, registrationId, strokes: cell.strokes }));
        } catch {
          setOffline(true);
          return;
        }
        if (status === "failed") {
          setOffline(true);
          return;
        }
        setOffline(false);
        if (status === "signed-out") {
          setProblem(refusals["signed-out"]!);
          return;
        }
        if (status !== "saved") setProblem(refusals[status] ?? "บันทึกบางหลุมไม่สำเร็จ");
        setPending((current) => {
          // A newer tap on the same cell while this one was saving: keep it for the next round.
          if (current[name] && (current[name].strokes !== cell.strokes || current[name].pickup !== cell.pickup)) return current;
          const next = { ...current };
          delete next[name];
          return next;
        });
        pendingRef.current = { ...pendingRef.current };
        delete pendingRef.current[name];
      }
    } finally {
      flushing.current = false;
      setSaving(false);
    }
  }, [onSave]);

  // Send again when the phone is back online, and every 20 seconds while anything is waiting.
  useEffect(() => {
    const retry = () => void flush();
    window.addEventListener("online", retry);
    const interval = window.setInterval(() => {
      if (Object.keys(pendingRef.current).length) retry();
    }, 20000);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(interval);
    };
  }, [flush]);

  // Changes left on this phone from before (no signal, page closed): show them and send them.
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      let kept: Record<string, Cell> = {};
      try {
        const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as Record<string, Cell>;
        const known = new Set(players.filter((player) => !player.locked).map((player) => player.registrationId));
        kept = Object.fromEntries(Object.entries(saved).filter(([name]) => known.has(name.split(":")[0])));
      } catch {
        window.localStorage.removeItem(storageKey);
      }
      restored.current = true;
      if (!Object.keys(kept).length) return;
      setCells((current) => ({ ...current, ...kept }));
      setEdited(new Set(Object.keys(kept).map((name) => name.split(":")[0])));
      pendingRef.current = kept;
      setPending(kept);
      void flush();
    });
    return () => {
      cancelled = true;
    };
  }, [flush, players, storageKey]);

  function change(player: LiveScorerPlayer, next: Cell) {
    const name = key(player.registrationId, hole);
    setCells((current) => ({ ...current, [name]: next }));
    setEdited((current) => (current.has(player.registrationId) ? current : new Set(current).add(player.registrationId)));
    setPending((current) => {
      const updated = { ...current, [name]: next };
      pendingRef.current = updated;
      return updated;
    });
    setProblem(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void flush();
    }, 700);
  }

  const index = hole - 1;
  const position = order.indexOf(index);
  const previousHole = position > 0 ? order[position - 1] + 1 : null;
  const nextHole = position < HOLES - 1 ? order[position + 1] + 1 : null;
  const holeDone = (holeIndex: number) =>
    players.every((player) => {
      const cell = cells[key(player.registrationId, holeIndex + 1)];
      return cell && (cell.strokes !== null || cell.pickup);
    });
  const waiting = Object.keys(pending).length;
  const par = players[0]?.pars[index] ?? 4;
  const strokeIndex = players[0]?.strokeIndex[index];
  const sameTee = players.every((player) => player.pars[index] === par);

  /** Running figure for the hint under each name: to par (or points) on the holes entered. */
  function running(player: LiveScorerPlayer) {
    let value = 0;
    let thru = 0;
    let noReturn = false;
    for (let i = 0; i < HOLES; i += 1) {
      const cell = cells[key(player.registrationId, i + 1)];
      if (!cell) continue;
      if (cell.strokes !== null) {
        thru += 1;
        if (metric === "points") value += Math.max(0, 2 + player.pars[i] + player.received[i] - cell.strokes);
        else value += cell.strokes - player.pars[i] - (metric === "net_to_par" ? player.received[i] : 0);
      } else if (cell.pickup) {
        thru += 1;
        if (metric !== "points") noReturn = true;
      }
    }
    if (!thru) return "ยังไม่มีสกอร์";
    if (noReturn) return `${thru} หลุม · มีหลุมเก็บลูก`;
    return `${liveMetricLabels[metric]} ${formatLiveValue(metric, value)} · ${thru} หลุม`;
  }

  return (
    <div className="grid gap-4" data-live-scorer>
      <nav aria-label="เลือกหลุม" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {order.map((holeIndex) => {
          const active = holeIndex === index;
          const done = holeDone(holeIndex);
          return (
            <button
              aria-current={active ? "step" : undefined}
              aria-label={`หลุม ${holeIndex + 1}${done ? " กรอกครบแล้ว" : ""}`}
              className={`flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold tabular-nums transition ${
                active
                  ? "bg-brand-600 text-white"
                  : done
                    ? "border border-brand-600 bg-brand-50 text-brand-700"
                    : "border border-line bg-white text-ink-muted"
              }`}
              data-hole-chip={holeIndex + 1}
              key={holeIndex}
              onClick={() => setHole(holeIndex + 1)}
              type="button"
            >
              {holeIndex + 1}
            </button>
          );
        })}
      </nav>

      <section aria-labelledby="hole-title" className="rounded-xl border border-line bg-white shadow-card">
        <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-h2 font-semibold text-ink" id="hole-title">
            หลุม <span className="tabular-nums">{hole}</span>
          </h2>
          <p className="text-base text-ink-muted tabular-nums">
            {sameTee ? <>พาร์ {par}</> : "พาร์ตามทีของแต่ละคน"}
            {strokeIndex ? <> · ความยาก (SI) {strokeIndex}</> : null}
          </p>
        </header>
        <ul className="divide-y divide-line">
          {players.map((player) => {
            const cell = cells[key(player.registrationId, hole)] ?? { pickup: false, strokes: null };
            const playerPar = player.pars[index];
            const received = metric === "to_par" ? 0 : player.received[index];
            const set = (strokes: number | null, pickup = false) => change(player, { pickup, strokes });
            const step = (delta: number) => {
              const base = cell.strokes ?? playerPar;
              set(Math.min(20, Math.max(1, cell.strokes === null ? base + (delta > 0 ? 0 : -1) : base + delta)));
            };
            return (
              <li className="grid gap-2 px-4 py-3" data-live-player={player.registrationId} key={player.registrationId}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="min-w-0 truncate text-h3 font-semibold text-ink">
                    {player.name}
                    {player.isMe ? <span className="ml-1.5 text-sm font-normal text-ink-muted">(คุณ)</span> : null}
                  </p>
                  <p className="shrink-0 text-sm text-ink-muted tabular-nums">
                    {!sameTee ? <>พาร์ {playerPar} · </> : null}
                    {received > 0 ? <>ได้ {received} สโตรก</> : null}
                  </p>
                </div>
                {player.locked ? (
                  <p className="text-sm text-ink-muted">การ์ดยืนยันแล้ว · หลุมนี้ {cell.strokes ?? (cell.pickup ? "เก็บลูก" : "–")}</p>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      aria-label={`ลด สกอร์ ${player.name}`}
                      className={`${buttonClass("secondary", "md")} size-12 shrink-0 px-0`}
                      onClick={() => step(-1)}
                      type="button"
                    >
                      <Minus className="size-5" aria-hidden="true" />
                    </button>
                    <button
                      aria-label={cell.strokes === null ? `ใส่พาร์ ${playerPar} ให้ ${player.name}` : `${player.name} ${cell.strokes} สโตรก`}
                      className={`flex h-12 min-w-0 flex-1 items-center justify-center rounded-lg border text-kpi font-semibold tabular-nums ${
                        cell.strokes === null ? "border-dashed border-line text-ink-subtle" : "border-line bg-canvas text-ink"
                      }`}
                      data-live-strokes
                      onClick={() => (cell.strokes === null ? set(playerPar) : undefined)}
                      type="button"
                    >
                      {cell.strokes ?? (cell.pickup ? <span className="text-base font-semibold text-ink">เก็บลูก</span> : <span className="text-base">พาร์ {playerPar}</span>)}
                    </button>
                    <button
                      aria-label={`เพิ่ม สกอร์ ${player.name}`}
                      className={`${buttonClass("secondary", "md")} size-12 shrink-0 px-0`}
                      onClick={() => step(1)}
                      type="button"
                    >
                      <Plus className="size-5" aria-hidden="true" />
                    </button>
                    <button
                      aria-pressed={cell.pickup}
                      className={`h-12 shrink-0 rounded-lg border px-3 text-sm font-semibold ${
                        cell.pickup ? "border-ink bg-ink text-white" : "border-line bg-white text-ink-muted"
                      }`}
                      onClick={() => set(null, !cell.pickup)}
                      type="button"
                    >
                      เก็บลูก
                    </button>
                  </div>
                )}
                <p className="text-sm text-ink-muted tabular-nums" data-live-running>{running(player)}</p>
              </li>
            );
          })}
        </ul>
        <footer className="grid grid-cols-2 gap-2 border-t border-line px-4 py-3">
          <button
            className={`${buttonClass("secondary", "md")} w-full`}
            disabled={previousHole === null}
            onClick={() => previousHole && setHole(previousHole)}
            type="button"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
            {previousHole ? `หลุม ${previousHole}` : "หลุมแรก"}
          </button>
          <button
            className={`${buttonClass("primary", "md")} w-full`}
            disabled={nextHole === null}
            onClick={() => nextHole && setHole(nextHole)}
            type="button"
          >
            {nextHole ? `หลุม ${nextHole}` : "หลุมสุดท้าย"}
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </footer>
      </section>

      <p aria-live="polite" className="text-sm text-ink-muted" data-live-save={waiting ? (offline ? "offline" : "waiting") : "saved"}>
        {problem ? (
          <span className="font-medium text-danger">{problem}</span>
        ) : waiting ? (
          offline ? (
            <>
              ยังไม่ได้ส่ง <span className="tabular-nums">{waiting}</span> รายการ เก็บไว้ในเครื่องแล้ว จะส่งเองเมื่อมีสัญญาณ{" "}
              <button className="font-semibold text-brand-600 underline" onClick={() => void flush()} type="button">
                ส่งตอนนี้
              </button>
            </>
          ) : (
            saving ? "กำลังบันทึก..." : "รอบันทึก..."
          )
        ) : (
          "บันทึกทุกหลุมแล้ว"
        )}
      </p>

      <section aria-labelledby="cards-title" className="grid gap-3">
        <h2 className="text-h2 font-semibold text-ink" id="cards-title">การ์ดของก๊วน</h2>
        <p className="text-sm text-ink-muted">
          จบรอบแล้วกดส่งการ์ดของแต่ละคน จากนั้นเจ้าของการ์ดยืนยัน และคนในก๊วนอีกคนยืนยันในฐานะ marker ครบสองขั้นแล้วการ์ดจึงนับเป็นผล
        </p>
        {players.map((player) => {
          const row = Array.from({ length: HOLES }, (_, i) => cells[key(player.registrationId, i + 1)] ?? { pickup: false, strokes: null });
          const missing = row.filter((cell) => cell.strokes === null && !cell.pickup).length;
          const sum = (from: number, to: number) => {
            const part = row.slice(from, to);
            return part.every((cell) => cell.strokes !== null) ? part.reduce((total, cell) => total + (cell.strokes ?? 0), 0) : null;
          };
          const out = sum(0, 9);
          const back = sum(9, 18);
          const handedIn = player.card.handedIn && !edited.has(player.registrationId);
          const playerWaiting = Object.keys(pending).some((name) => name.startsWith(`${player.registrationId}:`));
          const entryId = player.card.entryId;
          return (
            <article
              className="scroll-mt-20 rounded-xl border border-line bg-white p-4 shadow-card"
              data-live-card={player.registrationId}
              id={`card-${player.registrationId}`}
              key={player.registrationId}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-h3 font-semibold text-ink">
                  {player.name}
                  {player.isMe ? <span className="ml-1.5 text-sm font-normal text-ink-muted">(คุณ)</span> : null}
                </h3>
                <p className="text-sm font-medium text-ink-muted" data-live-card-state>
                  {player.locked
                    ? "ยืนยันแล้ว"
                    : handedIn
                      ? player.card.playerConfirmed
                        ? "ผู้เล่นยืนยันแล้ว รอ marker"
                        : "ส่งการ์ดแล้ว รอผู้เล่นยืนยัน"
                      : missing
                        ? `ยังขาด ${missing} หลุม`
                        : "ครบ 18 หลุม พร้อมส่ง"}
                </p>
              </div>
              <div className="mt-3 grid gap-2">
                {[
                  { from: 0, label: "OUT", total: out },
                  { from: 9, label: "IN", total: back },
                ].map((nine) => (
                  <table className="w-full table-fixed text-center text-sm tabular-nums" key={nine.label}>
                    <caption className="sr-only">
                      สกอร์ของ {player.name} หลุม {nine.from + 1}-{nine.from + 9}
                    </caption>
                    <thead>
                      <tr className="text-xs text-ink-subtle">
                        <th className="w-12 py-1 text-left font-medium" scope="col">หลุม</th>
                        {Array.from({ length: 9 }, (_, i) => (
                          <th className="font-medium" key={i} scope="col">{nine.from + i + 1}</th>
                        ))}
                        <th className="w-10 font-medium" scope="col">{nine.label}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="text-xs text-ink-subtle">
                        <th className="py-1 text-left font-medium" scope="row">พาร์</th>
                        {player.pars.slice(nine.from, nine.from + 9).map((value, i) => <td key={i}>{value}</td>)}
                        <td>{player.pars.slice(nine.from, nine.from + 9).reduce((a, b) => a + b, 0)}</td>
                      </tr>
                      <tr className="text-ink">
                        <th className="py-1 text-left text-xs font-medium text-ink-subtle" scope="row">สกอร์</th>
                        {row.slice(nine.from, nine.from + 9).map((cell, i) => (
                          <td key={i}>{cell.strokes ?? (cell.pickup ? "X" : "·")}</td>
                        ))}
                        <td className="font-semibold">{nine.total ?? "–"}</td>
                      </tr>
                    </tbody>
                  </table>
                ))}
                <p className="text-right text-sm text-ink-muted">
                  รวม <span className="text-base font-semibold tabular-nums text-ink">{out !== null && back !== null ? out + back : "–"}</span>
                  {" "}· พาร์ <span className="tabular-nums">{player.pars.reduce((a, b) => a + b, 0)}</span>
                </p>
              </div>
              {player.locked ? null : (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {!handedIn ? (
                    <form action={submitAction}>
                      <input name="eventId" type="hidden" value={eventId} />
                      <input name="registrationId" type="hidden" value={player.registrationId} />
                      <button className={buttonClass("primary", "md")} disabled={missing > 0 || playerWaiting} type="submit">
                        ส่งการ์ด
                      </button>
                    </form>
                  ) : null}
                  {!handedIn && (missing > 0 || playerWaiting) ? (
                    <p className="text-sm text-ink-muted">{playerWaiting ? "รอบันทึกให้ครบก่อน" : "กรอกให้ครบ 18 หลุมก่อน (เก็บลูกนับว่ากรอกแล้ว)"}</p>
                  ) : null}
                  {handedIn && entryId && player.isMe && !player.card.playerConfirmed ? (
                    <form action={confirmAction}>
                      <input name="eventId" type="hidden" value={eventId} />
                      <input name="entryId" type="hidden" value={entryId} />
                      <input name="registrationId" type="hidden" value={player.registrationId} />
                      <input name="role" type="hidden" value="player" />
                      <button className={buttonClass("primary", "md")} type="submit">ยืนยันการ์ดของฉัน</button>
                    </form>
                  ) : null}
                  {handedIn && entryId && !player.isMe && player.card.playerConfirmed && !player.card.markerConfirmed ? (
                    <form action={confirmAction}>
                      <input name="eventId" type="hidden" value={eventId} />
                      <input name="entryId" type="hidden" value={entryId} />
                      <input name="registrationId" type="hidden" value={player.registrationId} />
                      <input name="role" type="hidden" value="marker" />
                      <button className={buttonClass("primary", "md")} type="submit">ยืนยันในฐานะ marker</button>
                    </form>
                  ) : null}
                  {handedIn && !player.isMe && !player.card.playerConfirmed ? (
                    <p className="text-sm text-ink-muted">
                      {player.guest ? "แขกยืนยันเองไม่ได้ ให้เจ้าหน้าที่ยืนยันแทน" : `รอ ${player.name} ยืนยันการ์ดของตัวเองก่อน`}
                    </p>
                  ) : null}
                  {handedIn && player.isMe && player.card.playerConfirmed && !player.card.markerConfirmed ? (
                    <p className="text-sm text-ink-muted">รอคนในก๊วนยืนยันในฐานะ marker</p>
                  ) : null}
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
