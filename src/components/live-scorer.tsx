"use client";

import { ChevronLeft, ChevronRight, Minus, Plus, RefreshCw } from "lucide-react";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ScoreCardTable } from "@/components/events-score-card-table";
import { ScorePinForm, linkRefusal } from "@/components/events-score-pin-form";
import { ScoreAllConfirmed, ScoreHandIn, ScoreSigning } from "@/components/events-score-signing";
import { buttonClass, card as cardClass } from "@/components/ui/styles";
import { HOLES } from "@/lib/scoring/engine";
import { type CardHoles, type GroupCard, type GroupNow, type ScorerRule, mayTypeCard, openHoles } from "@/lib/scoring/group-card";
import {
  type GroupSync,
  type HoleCell,
  type SaveInput,
  type SaveStatus,
  type SyncState,
  type SyncStorage,
  type Who,
  asksAgain,
  cellText,
  createGroupSync,
  shownCell,
  splitKey,
} from "@/lib/scoring/group-sync";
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
  /** A guest (no member account): cannot confirm on the signed-in page. */
  guest: boolean;
  /** There is a phone number on record, so this player can sign on the group's page. */
  hasPhone?: boolean;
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
  /** Length of each hole from the player's tee, when the club entered it. */
  yards?: number[] | null;
};

export type SaveAnswer = { group?: GroupNow | null; status: SaveStatus };
export type LinkAnswer = { group: GroupNow | null; status: string; waiting?: number };

/** What the page of a group's QR can do besides saving holes. Nobody is signed in there. */
export type LiveScorerLink = {
  /** Null while staff keep the standings to themselves. */
  boardHref: string | null;
  checkWho: (who: Who) => Promise<LinkAnswer>;
  handIn: (registrationIds: string[], who?: Who) => Promise<LinkAnswer>;
  sign: (who: Who) => Promise<LinkAnswer>;
};

const everybody: ScorerRule = { mode: "group", scorer: null };

/** The phone's storage; a browser that refuses it only loses holes when the page is closed. */
const phoneStorage: SyncStorage = {
  read(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {}
  },
};

function startingGroup(players: LiveScorerPlayer[], rule: ScorerRule): GroupNow {
  const cards = players.map(({ card, locked, pickups, registrationId, strokes }) => ({ ...card, pickups, registrationId, strokes, updatedAt: null, verified: locked }));
  return { ...rule, cards, now: "", open: true, pinLockedUntil: null };
}

/** Brings a heading into view, clear of the bars at the top and bottom, and tells screen readers. */
function show(id: string) {
  const heading = document.getElementById(id);
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}

/** The web app was updated while this page stood open: its calls are not known any more. */
function outdated(error: unknown) {
  if (unstable_isUnrecognizedActionError(error)) return { status: "outdated" as const };
  throw error;
}

/** Keeps the phone and the server in step: on opening, back in front, back online, and while holes wait. */
function useGroupSync(create: () => GroupSync) {
  const [sync] = useState(create);
  const state = useSyncExternalStore(sync.subscribe, sync.getState, sync.getState);
  useEffect(() => {
    sync.restore();
    void sync.sync();
    const look = () => {
      if (document.visibilityState === "visible") void sync.sync(true);
    };
    const retry = window.setInterval(() => {
      if (Object.keys(sync.getState().pending).length) void sync.sync();
    }, 20_000);
    window.addEventListener("online", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(retry);
      window.removeEventListener("online", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [sync]);
  return [sync, state] as const;
}

/**
 * Hole-by-hole score entry for one pairing group on a phone: signed in at /member/scoring, or with
 * `link` on the page of the group's QR. Every hole is kept on the phone until the server has it
 * (group-sync.ts), so a weak signal on the course loses nothing.
 */
export function LiveScorer({
  confirmAction,
  eventId,
  link,
  metric,
  onLoad,
  onSave,
  players,
  rule = everybody,
  startHole,
  storageId = eventId,
  submitAction,
}: {
  confirmAction?: (formData: FormData) => Promise<void>;
  eventId: string;
  link?: LiveScorerLink;
  metric: LiveMetric;
  /** The group as the server has it now, to show what others typed meanwhile. */
  onLoad?: () => Promise<GroupNow | SaveStatus | null>;
  onSave: (input: SaveInput) => Promise<SaveAnswer>;
  players: LiveScorerPlayer[];
  /** Who may type whose card. */
  rule?: ScorerRule;
  startHole: number | null;
  /** Under which name this phone keeps holes that are not sent yet. */
  storageId?: string;
  submitAction?: (formData: FormData) => Promise<void>;
}) {
  const me = players.find((player) => player.isMe)?.registrationId;
  const [sync, state] = useGroupSync(() =>
    createGroupSync({
      group: startingGroup(players, rule),
      load: onLoad,
      me,
      save: (input) => onSave(input).catch(outdated),
      storage: phoneStorage,
      storageId,
    }),
  );
  const { group } = state;

  const cardOf = (registrationId: string) => group.cards.find((item) => item.registrationId === registrationId);
  const nameOf = (registrationId: string) => players.find((player) => player.registrationId === registrationId)?.name ?? "ผู้เล่น";
  const mayType = (registrationId: string) => group.open && !state.asking && mayTypeCard(group, state.typist, registrationId);
  /** Holes as this phone shows them: what is waiting here on top of what the server has. */
  const holesOf = (registrationId: string): CardHoles => {
    const cells = Array.from({ length: HOLES }, (_, i) => shownCell(state, registrationId, i + 1));
    return { pickups: cells.map((cell) => cell.pickup), strokes: cells.map((cell) => cell.strokes) };
  };
  const waiting = Object.keys(state.pending).map((key) => splitKey(key).registrationId);

  // Players whose card this phone may type come first; everybody else's is there to follow.
  const inGroup = players.filter((player) => cardOf(player.registrationId));
  const typing = inGroup.filter((player) => mayType(player.registrationId));
  const watching = inGroup.filter((player) => !mayType(player.registrationId));
  const wanted = typing.length ? typing : inGroup;

  const order = holeOrder(startHole);
  /** Where the round stood when the page was opened: it must not move under a finger while typing. */
  const firstOpen = order.find((index) => wanted.some((player) => !player.locked && player.strokes[index] === null && !player.pickups[index])) ?? order[0];
  const [picked, setPicked] = useState<number | null>(null);
  const hole = picked ?? firstOpen + 1;
  const holeRef = useRef<HTMLElement>(null);

  function go(next: number) {
    setPicked(next);
    holeRef.current?.scrollIntoView({ block: "start" });
  }

  const allConfirmed = group.cards.length > 0 && group.cards.every((item) => item.verified);
  const handedIn = (item: GroupCard) => item.handedIn && !waiting.includes(item.registrationId);
  // On the group's page the holes step aside once this phone's cards are handed in: signing is next.
  const [correcting, setCorrecting] = useState(false);
  const allHandedIn = wanted.map((player) => cardOf(player.registrationId)!).every((item) => item.verified || handedIn(item));
  const signingNext = Boolean(link) && allHandedIn && !correcting;
  const anyHandedIn = group.cards.some((item) => item.handedIn && !item.verified);

  /** A step on the group's page. Its answer brings the group as it is now. */
  async function step(call: Promise<LinkAnswer>) {
    const answer: LinkAnswer = await call.catch(outdated).catch(() => ({ group: null, status: "offline" })).then((value) => ({ group: null, ...value }));
    if (answer.group) sync.take(answer.group);
    return { ...answer, refusal: linkRefusal(answer.status, answer.group?.pinLockedUntil) };
  }

  async function handIn(registrationIds: string[]) {
    const answer = await step(link!.handIn(registrationIds, state.who ?? undefined));
    if (asksAgain(answer.status)) sync.setWho(null, answer.status as SaveStatus);
    if (answer.status !== "submitted" && answer.status !== "unchanged") return answer.refusal;
    setCorrecting(false);
    window.requestAnimationFrame(() => show("sign-title"));
    return null;
  }

  async function sign(who: Who) {
    const answer = await step(link!.sign(who));
    return { refusal: answer.status === "signed" ? null : answer.refusal, waiting: answer.waiting ?? 0 };
  }

  async function sayWho(who: Who) {
    const answer = await step(link!.checkWho(who));
    if (answer.status !== "ok") return answer.refusal;
    sync.setWho(who);
    return null;
  }

  const people = inGroup.map(({ hasPhone = false, name, registrationId }) => ({ hasPhone, name, registrationId }));
  const signing = link && anyHandedIn ? <ScoreSigning cards={group.cards} onSign={sign} people={people} /> : null;

  return (
    <div className="grid gap-4" data-live-scorer>
      {allConfirmed && link ? <ScoreAllConfirmed boardHref={link.boardHref} /> : null}

      {link && !group.open && !allConfirmed ? (
        <p className="rounded-xl border border-warning/20 bg-warning-bg p-4 text-base font-medium text-warning" role="status">
          ปิดรับสกอร์จากก๊วนนี้แล้ว ถ้ายังลงไม่ครบ แจ้งเจ้าหน้าที่สกอร์
        </p>
      ) : null}

      {allConfirmed || !group.open ? null : link && state.asking && !signingNext ? (
        <section aria-labelledby="who-title" className={`${cardClass} grid gap-3`} data-score-who>
          <h2 className="text-h2 font-semibold text-ink" id="who-title">ใครเป็นคนลงสกอร์</h2>
          <p className="text-base text-ink-muted">
            {group.mode === "one"
              ? `เจ้าหน้าที่ให้ ${nameOf(group.scorer ?? "")} ลงสกอร์ให้ทั้งก๊วน คนอื่นดูสกอร์ได้ด้านล่าง`
              : "ก๊วนนี้ต่างคนต่างลงสกอร์ของตัวเอง"}{" "}
            ยืนยันครั้งเดียว เครื่องนี้จะจำไว้
          </p>
          <ScorePinForm
            key={`${group.mode}:${group.scorer}`}
            message={asksAgain(state.trouble) ? linkRefusal(state.trouble!) : null}
            onSubmit={sayWho}
            people={group.mode === "one" ? people.filter((person) => person.registrationId === group.scorer) : people}
            submitLabel="เริ่มลงสกอร์"
          />
        </section>
      ) : (
        <WhoTypes nameOf={nameOf} onSwitch={link && state.who ? () => sync.setWho(null) : undefined} state={state} />
      )}

      {state.overruled.length ? (
        <section className="rounded-xl border border-warning/20 bg-warning-bg p-4 text-base text-ink" data-live-overruled role="status">
          <p className="font-semibold text-warning">มีหลุมที่ใช้ค่าจากคนอื่น ตรวจอีกครั้ง</p>
          <ul className="mt-1 list-disc pl-5">
            {state.overruled.map(({ hole: number, mine, registrationId, theirs }) => (
              <li key={`${registrationId}:${number}`}>
                หลุม {number} ของ {nameOf(registrationId)} ใช้ {cellText(theirs)} (เครื่องนี้ใส่ไว้ {cellText(mine)}){" "}
                {cardOf(registrationId)?.verified ? "เพราะการ์ดยืนยันแล้ว" : "เพราะมีคนแก้ทีหลัง"}
              </li>
            ))}
          </ul>
          <button className={`${buttonClass("secondary", "sm")} mt-2`} onClick={sync.dismiss} type="button">รับทราบ</button>
        </section>
      ) : null}

      {signingNext ? signing : null}

      {signingNext || allConfirmed ? null : (
        <>
          <HolePicker
            done={(index) => !wanted.some(({ registrationId }) => !cardOf(registrationId)?.verified && openHoles(holesOf(registrationId)).includes(index + 1))}
            hole={hole}
            onPick={go}
            order={order}
          />
          <section aria-labelledby="hole-title" className="rounded-xl border border-line bg-white shadow-card" ref={holeRef}>
            <HoleHeader hole={hole} players={inGroup} />
            <ul className="divide-y divide-line">
              {[...typing, ...watching].map((player) => (
                <PlayerHole
                  card={cardOf(player.registrationId)!}
                  hole={hole}
                  holes={holesOf(player.registrationId)}
                  key={player.registrationId}
                  metric={metric}
                  onChange={mayType(player.registrationId) ? (cell) => sync.change(player.registrationId, hole, cell) : undefined}
                  ownTee={!sameHole(inGroup, hole - 1)}
                  player={player}
                />
              ))}
            </ul>
            <footer className="sticky bottom-0 z-10 grid grid-cols-2 gap-2 rounded-b-xl border-t border-line bg-white px-4 py-3">
              <SaveLine canSwitch={Boolean(link)} onRetry={() => void sync.sync()} state={state} />
              <HoleSteps hole={hole} onGo={go} order={order} />
            </footer>
          </section>
        </>
      )}

      <section aria-labelledby="cards-title" className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-h2 font-semibold text-ink outline-none" id="cards-title" tabIndex={-1}>การ์ดของก๊วน</h2>
          {onLoad ? (
            <button className={buttonClass("ghost", "sm")} disabled={state.saving} onClick={() => void sync.sync(true)} type="button">
              <RefreshCw className="size-4" aria-hidden="true" />
              ดูล่าสุด
            </button>
          ) : null}
        </div>
        <p className="text-sm text-ink-muted">
          {link
            ? "จบรอบแล้วส่งการ์ด จากนั้นทุกคนเซ็นด้วยเลขท้ายเบอร์โทรของตัวเอง ครบแล้วการ์ดจึงนับเป็นผล"
            : "จบรอบแล้วกดส่งการ์ดของแต่ละคน จากนั้นเจ้าของการ์ดยืนยัน และคนในก๊วนอีกคนยืนยันในฐานะ marker ครบสองขั้นแล้วการ์ดจึงนับเป็นผล"}
        </p>
        {inGroup.map((player) => {
          const holes = holesOf(player.registrationId);
          const item = { ...cardOf(player.registrationId)!, ...holes };
          const missing = openHoles(holes).length;
          const sent = handedIn(item);
          return (
            <article
              className="scroll-mt-20 rounded-xl border border-line bg-white p-4 shadow-card"
              data-live-card={player.registrationId}
              id={`card-${player.registrationId}`}
              key={player.registrationId}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-h3 font-semibold text-ink"><PlayerName player={player} /></h3>
                <p className="text-sm font-medium text-ink-muted" data-live-card-state>{cardState(item, sent, missing, Boolean(link))}</p>
              </div>
              <div className="mt-3">
                <ScoreCardTable card={holes} name={player.name} pars={player.pars} />
              </div>
              {link || item.verified || !confirmAction || !submitAction ? null : (
                <MemberCardSteps
                  card={item}
                  confirmAction={confirmAction}
                  eventId={eventId}
                  handedIn={sent}
                  mayType={mayType(player.registrationId)}
                  missing={missing}
                  player={player}
                  submitAction={submitAction}
                  unsent={waiting.includes(player.registrationId)}
                />
              )}
            </article>
          );
        })}
        {link && typing.length && !allHandedIn ? (
          <ScoreHandIn cards={typing.map((player) => cardOf(player.registrationId)!)} nameOf={nameOf} onHandIn={handIn} unsent={waiting.length > 0} />
        ) : null}
        {link && group.open && allHandedIn && !allConfirmed ? (
          <div className="grid gap-1">
            <button className={`${buttonClass("secondary", "md")} w-full`} onClick={() => setCorrecting(!correcting)} type="button">
              {correcting ? "ไม่แก้แล้ว กลับไปเซ็นการ์ด" : "แก้สกอร์"}
            </button>
            <p className="text-sm text-ink-muted">แก้แล้วต้องส่งการ์ดใบนั้นและเซ็นใหม่</p>
          </div>
        ) : null}
      </section>

      {signingNext ? null : signing}
    </div>
  );
}

function PlayerName({ player }: { player: LiveScorerPlayer }) {
  return (
    <>
      {player.name}
      {player.isMe ? <span className="ml-1.5 text-sm font-normal text-ink-muted">(คุณ)</span> : null}
    </>
  );
}

/** One line about who keeps score, when it is not simply everybody. */
function WhoTypes({ nameOf, onSwitch, state }: { nameOf: (registrationId: string) => string; onSwitch?: () => void; state: SyncState }) {
  const { group, typist } = state;
  const scorer = group.mode === "one" ? group.scorer : null;
  if (group.mode !== "own" && !scorer) return null;
  const text = scorer
    ? scorer !== typist
      ? `${nameOf(scorer)} เป็นคนลงสกอร์ให้ทั้งก๊วน หน้านี้ดูได้อย่างเดียว`
      : onSwitch
        ? `${nameOf(scorer)} ลงสกอร์ให้ทั้งก๊วนจากเครื่องนี้`
        : "คุณเป็นคนลงสกอร์ให้ทั้งก๊วน"
    : onSwitch && typist
      ? `เครื่องนี้ลงสกอร์ของ ${nameOf(typist)}`
      : "ต่างคนต่างลงสกอร์ของตัวเอง การ์ดของคนอื่นดูได้อย่างเดียว";
  return (
    <p className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl border border-line bg-white px-4 py-2 text-base text-ink" data-score-typist>
      {text}
      {onSwitch ? (
        <button className={buttonClass("ghost", "sm")} onClick={onSwitch} type="button">เปลี่ยนคน</button>
      ) : null}
    </p>
  );
}

function HolePicker({ done, hole, onPick, order }: { done: (index: number) => boolean; hole: number; onPick: (hole: number) => void; order: number[] }) {
  return (
    <nav aria-label="เลือกหลุม" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {order.map((index) => {
        const active = index === hole - 1;
        const filled = done(index);
        return (
          <button
            aria-current={active ? "step" : undefined}
            aria-label={`หลุม ${index + 1}${filled ? " กรอกครบแล้ว" : ""}`}
            className={`flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold tabular-nums transition ${
              active ? "bg-brand-600 text-white" : filled ? "border border-brand-600 bg-brand-50 text-brand-700" : "border border-line bg-white text-ink-muted"
            }`}
            data-hole-chip={index + 1}
            key={index}
            onClick={() => onPick(index + 1)}
            type="button"
          >
            {index + 1}
          </button>
        );
      })}
    </nav>
  );
}

/** Everybody plays this hole with the same par, SI and length. */
function sameHole(players: LiveScorerPlayer[], index: number) {
  const text = (player: LiveScorerPlayer) => [player.pars[index], player.strokeIndex[index], player.yards?.[index]].join();
  return players.every((player) => text(player) === text(players[0]));
}

/** Stays at the top of the screen: the hole, its par, SI and length. */
function HoleHeader({ hole, players }: { hole: number; players: LiveScorerPlayer[] }) {
  const same = sameHole(players, hole - 1);
  const first = players[0];
  const yards = first?.yards?.[hole - 1];
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 rounded-t-xl border-b border-line bg-white px-4 py-2">
      <h2 className="shrink-0 text-h2 font-semibold text-ink" id="hole-title">
        หลุม <span className="tabular-nums">{hole}</span>
      </h2>
      {same && first ? (
        <dl className="flex gap-4 text-center" data-hole-facts>
          <Fact label="พาร์" value={first.pars[hole - 1]} />
          <Fact label="ลำดับความยาก (SI)" value={first.strokeIndex[hole - 1]} />
          {yards ? <Fact label="หลา" value={yards} /> : null}
        </dl>
      ) : (
        <p className="text-right text-sm text-ink-muted">พาร์และ SI ตามทีของแต่ละคน</p>
      )}
    </header>
  );
}

function Fact({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-h3 font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  );
}

/** Large keys with a strong edge: used outdoors, with one thumb. */
const keyClass =
  "flex size-14 shrink-0 touch-manipulation items-center justify-center rounded-lg border-2 border-brand-600 bg-white text-brand-600 transition active:bg-brand-50";

/** One player on the hole being played; without `onChange` it can only be read. */
function PlayerHole({
  card,
  hole,
  holes,
  metric,
  onChange,
  ownTee,
  player,
}: {
  card: GroupCard;
  hole: number;
  holes: CardHoles;
  metric: LiveMetric;
  onChange?: (cell: HoleCell) => void;
  /** Tees differ in this group: par, SI and length belong to the player, not to the hole. */
  ownTee: boolean;
  player: LiveScorerPlayer;
}) {
  const strokes = holes.strokes[hole - 1];
  const pickup = holes.pickups[hole - 1];
  const par = player.pars[hole - 1];
  const received = metric === "to_par" ? 0 : player.received[hole - 1];
  const yards = player.yards?.[hole - 1];
  const set = (value: number | null, pickedUp = false) => onChange?.({ pickup: pickedUp, strokes: value });
  // The first tap on + gives par, on − one under: most holes end near par.
  const step = (delta: number) => set(Math.min(20, Math.max(1, strokes === null ? par + Math.min(delta, 0) : strokes + delta)));

  return (
    <li className="grid gap-2 px-4 py-3" data-live-player={player.registrationId}>
      <div>
        <p className="truncate text-h3 font-semibold text-ink"><PlayerName player={player} /></p>
        <p className="flex flex-wrap gap-x-2 text-sm text-ink-muted tabular-nums">
          {ownTee ? (
            <span className="font-medium text-ink">
              พาร์ {par} · SI {player.strokeIndex[hole - 1]}
              {yards ? ` · ${yards} หลา` : ""}
            </span>
          ) : null}
          {received > 0 ? <span className="font-medium text-ink">ได้ {received} สโตรก</span> : null}
          <span data-live-running>{runningText(player, holes, metric)}</span>
        </p>
      </div>
      {card.verified ? (
        <p className="text-base text-ink-muted">การ์ดยืนยันแล้ว · หลุมนี้ {strokes ?? (pickup ? "เก็บลูก" : "–")}</p>
      ) : !onChange ? (
        <p className="text-base text-ink-muted">
          หลุมนี้ <span className="font-semibold tabular-nums text-ink" data-live-strokes>{strokes ?? (pickup ? "เก็บลูก" : "ยังไม่มี")}</span>
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <button aria-label={`ลด สกอร์ ${player.name}`} className={keyClass} onClick={() => step(-1)} type="button">
            <Minus className="size-6" aria-hidden="true" />
          </button>
          <button
            aria-label={strokes === null ? `ใส่พาร์ ${par} ให้ ${player.name}` : `${player.name} ${strokes} สโตรก`}
            className={`flex h-14 min-w-0 flex-1 touch-manipulation items-center justify-center rounded-lg border-2 text-kpi font-semibold tabular-nums ${
              strokes === null ? "border-dashed border-ink-subtle text-ink-muted" : "border-ink bg-white text-ink"
            }`}
            data-live-strokes
            onClick={() => (strokes === null ? set(par) : undefined)}
            type="button"
          >
            {strokes ?? <span className={`text-base ${pickup ? "text-ink" : ""}`}>{pickup ? "เก็บลูก" : `พาร์ ${par}`}</span>}
          </button>
          <button aria-label={`เพิ่ม สกอร์ ${player.name}`} className={keyClass} onClick={() => step(1)} type="button">
            <Plus className="size-6" aria-hidden="true" />
          </button>
          <button
            aria-pressed={pickup}
            className={`h-14 shrink-0 touch-manipulation rounded-lg border-2 px-3 text-sm font-semibold ${pickup ? "border-ink bg-ink text-white" : "border-ink-subtle bg-white text-ink"}`}
            onClick={() => set(null, !pickup)}
            type="button"
          >
            เก็บลูก
          </button>
        </div>
      )}
    </li>
  );
}

/** Running figure under each name: to par (or points) on the holes entered. */
function runningText(player: LiveScorerPlayer, holes: CardHoles, metric: LiveMetric) {
  const played = holes.strokes.flatMap((strokes, i) => (strokes === null ? [] : [{ i, strokes }]));
  const pickups = holes.pickups.filter(Boolean).length;
  const thru = played.length + pickups;
  if (!thru) return "ยังไม่มีสกอร์";
  if (pickups && metric !== "points") return `${thru} หลุม · มีหลุมเก็บลูก`;
  const value = played.reduce((sum, { i, strokes }) => {
    if (metric === "points") return sum + Math.max(0, 2 + player.pars[i] + player.received[i] - strokes);
    return sum + strokes - player.pars[i] - (metric === "net_to_par" ? player.received[i] : 0);
  }, 0);
  return `${liveMetricLabels[metric]} ${formatLiveValue(metric, value)} · ${thru} หลุม`;
}

/** Previous and next hole in playing order; after the last one the way leads to the cards. */
function HoleSteps({ hole, onGo, order }: { hole: number; onGo: (hole: number) => void; order: number[] }) {
  const position = order.indexOf(hole - 1);
  const previous = position > 0 ? order[position - 1] + 1 : null;
  const next = position < HOLES - 1 ? order[position + 1] + 1 : null;
  return (
    <>
      <button className={`${buttonClass("secondary", "lg")} w-full`} disabled={previous === null} onClick={() => previous && onGo(previous)} type="button">
        <ChevronLeft className="size-5" aria-hidden="true" />
        {previous ? `หลุม ${previous}` : "หลุมแรก"}
      </button>
      <button
        className={`${buttonClass("primary", "lg")} w-full`}
        onClick={() => (next ? onGo(next) : show("cards-title"))}
        type="button"
      >
        {next ? `หลุม ${next}` : "ตรวจการ์ด"}
        <ChevronRight className="size-5" aria-hidden="true" />
      </button>
    </>
  );
}

const troubleText: Partial<Record<NonNullable<SyncState["trouble"]>, string>> = {
  closed: "ปิดรับสกอร์จากก๊วนแล้ว แจ้งเจ้าหน้าที่สกอร์",
  "not-allowed": "เครื่องนี้ลงสกอร์ใบนี้ไม่ได้แล้ว แจ้งเจ้าหน้าที่สกอร์",
  outdated: "ระบบเพิ่งอัปเดต โหลดหน้านี้ใหม่แล้วจะส่งให้เอง",
  "pin-locked": "มีคนใส่เลขท้ายเบอร์โทรผิดหลายครั้ง จะส่งเองเมื่อครบ 15 นาที",
  replaced: "QR ใบนี้ถูกเปลี่ยนแล้ว สแกน QR ใบใหม่ของก๊วนด้วยเครื่องนี้ แล้วจะส่งให้เอง",
  "signed-out": "หมดเวลาเข้าสู่ระบบ เข้าสู่ระบบใหม่แล้วจะส่งให้เอง",
};

/** Always in sight: is everything on the server, and if not, what happens with it. */
function SaveLine({ canSwitch, onRetry, state }: { canSwitch: boolean; onRetry: () => void; state: SyncState }) {
  const waiting = Object.keys(state.pending).length;
  const kept = (
    <>
      ยังไม่ได้ส่ง <span className="tabular-nums">{waiting}</span> รายการ เก็บไว้ในเครื่องแล้ว
    </>
  );
  const canSend = Object.keys(state.pending).some((key) => mayTypeCard(state.group, state.typist, splitKey(key).registrationId));
  return (
    <p aria-live="polite" className="col-span-2 text-sm text-ink" data-live-save={waiting ? (state.trouble ?? "waiting") : "saved"}>
      {!waiting ? (
        "บันทึกทุกหลุมแล้ว"
      ) : state.asking ? (
        <>{kept} จะส่งเมื่อบอกว่าใครเป็นคนลงสกอร์</>
      ) : state.trouble === "offline" ? (
        <>
          {kept} จะส่งเองเมื่อมีสัญญาณ{" "}
          <button className="font-semibold text-brand-600 underline" onClick={onRetry} type="button">ส่งตอนนี้</button>
        </>
      ) : state.trouble ? (
        <>
          <span className="font-medium text-danger">{troubleText[state.trouble]}</span> ({kept}){" "}
          {state.trouble === "outdated" || state.trouble === "signed-out" ? (
            <button className="font-semibold text-brand-600 underline" onClick={() => window.location.reload()} type="button">โหลดหน้าใหม่</button>
          ) : null}
        </>
      ) : canSend ? (
        "กำลังบันทึก..."
      ) : (
        <>{kept} เป็นการ์ดที่เครื่องนี้ลงไม่ได้แล้ว {canSwitch ? "กด “เปลี่ยนคน” เพื่อส่ง" : "บอกคนลงสกอร์ของก๊วน"}</>
      )}
    </p>
  );
}

function cardState(card: GroupCard, handedIn: boolean, missing: number, link: boolean) {
  if (card.verified) return "ยืนยันแล้ว";
  if (handedIn) return link ? "ส่งการ์ดแล้ว รอเซ็น" : card.playerConfirmed ? "ผู้เล่นยืนยันแล้ว รอ marker" : "ส่งการ์ดแล้ว รอผู้เล่นยืนยัน";
  return missing ? `ยังขาด ${missing} หลุม` : "ครบ 18 หลุม พร้อมส่ง";
}

/** Hand in and confirm one card on the signed-in page: first its player, then somebody else as marker. */
function MemberCardSteps({
  card,
  confirmAction,
  eventId,
  handedIn,
  mayType,
  missing,
  player,
  submitAction,
  unsent,
}: {
  card: GroupCard;
  confirmAction: (formData: FormData) => Promise<void>;
  eventId: string;
  handedIn: boolean;
  mayType: boolean;
  missing: number;
  player: LiveScorerPlayer;
  submitAction: (formData: FormData) => Promise<void>;
  /** Holes of this card still wait on this phone. */
  unsent: boolean;
}) {
  const ids = (
    <>
      <input name="eventId" type="hidden" value={eventId} />
      <input name="registrationId" type="hidden" value={player.registrationId} />
    </>
  );
  const confirm = (role: "marker" | "player", label: string) => (
    <form action={confirmAction}>
      {ids}
      <input name="entryId" type="hidden" value={card.entryId ?? ""} />
      <input name="role" type="hidden" value={role} />
      <button className={buttonClass("primary", "md")} type="submit">{label}</button>
    </form>
  );
  const note = (text: string) => <p className="text-sm text-ink-muted">{text}</p>;

  let step: React.ReactNode;
  if (!handedIn && !mayType) {
    step = note("รอคนลงสกอร์ส่งการ์ดใบนี้");
  } else if (!handedIn) {
    step = (
      <>
        <form action={submitAction}>
          {ids}
          <button className={buttonClass("primary", "md")} disabled={missing > 0 || unsent} type="submit">ส่งการ์ด</button>
        </form>
        {unsent ? note("รอบันทึกให้ครบก่อน") : missing ? note("กรอกให้ครบ 18 หลุมก่อน (เก็บลูกนับว่ากรอกแล้ว)") : null}
      </>
    );
  } else if (player.isMe) {
    step = card.playerConfirmed ? note("รอคนในก๊วนยืนยันในฐานะ marker") : confirm("player", "ยืนยันการ์ดของฉัน");
  } else if (!card.playerConfirmed) {
    step = note(player.guest ? "แขกเซ็นผ่าน QR ของก๊วน หรือให้เจ้าหน้าที่ยืนยันแทน" : `รอ ${player.name} ยืนยันการ์ดของตัวเองก่อน`);
  } else if (!card.markerConfirmed) {
    step = confirm("marker", "ยืนยันในฐานะ marker");
  }
  return step ? <div className="mt-3 flex flex-wrap items-center gap-2">{step}</div> : null;
}
