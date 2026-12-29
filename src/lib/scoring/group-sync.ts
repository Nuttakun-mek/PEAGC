// What one phone shows and sends while its group keeps score. Several phones may be open on the same
// cards, some without signal for a while: every hole is kept on the phone until the server has it,
// and the newest value of a hole wins, whoever typed it. No React and no browser here, so the rules
// can be tested; live-scorer.tsx draws it.

import { HOLES } from "./engine";
import { type CardHoles, type GroupCard, type GroupNow, asksWhoTypes, mayTypeCard } from "./group-card";

export type HoleCell = { pickup: boolean; strokes: number | null };

/**
 * A hole typed on this phone and not on the server yet. `at` = when it was typed (phone clock),
 * `base` = what the phone showed before; both missing on holes stored by an older version.
 */
export type PendingCell = HoleCell & { at?: number; base?: HoleCell };

/** Who is typing on a phone that is not signed in: a player and the last four digits of their phone. */
export type Who = { pin: string; registrationId: string };

export type SaveInput = { hole: number; pickup: boolean; registrationId: string; strokes: number | null; who?: Who };

export type SaveStatus =
  | "closed"
  | "failed"
  | "invalid"
  | "locked"
  | "no-phone"
  | "not-allowed"
  | "not-found"
  /** The web app was updated since this page was opened. */
  | "outdated"
  | "pin-locked"
  /** Staff made a new link for the group; this one is gone. */
  | "replaced"
  | "saved"
  | "signed-out"
  | "who"
  | "wrong-pin";

/** Holes the server will never take: nothing to send again. Every other refusal keeps the hole. */
const finalRefusals = new Set<SaveStatus>(["invalid", "locked", "not-found"]);

/** The person who types has to say again who they are. */
export function asksAgain(status: string | null) {
  return status === "no-phone" || status === "who" || status === "wrong-pin";
}

export type Overruled = { hole: number; mine: HoleCell; registrationId: string; theirs: HoleCell };

export type SyncState = {
  /** On a group's link: this phone still has to say who is typing. */
  asking: boolean;
  group: GroupNow;
  /** Holes somebody else changed after this phone, or that a confirmed card did not take. */
  overruled: Overruled[];
  pending: Record<string, PendingCell>;
  saving: boolean;
  /** Why holes are still waiting; null = nothing is wrong. "offline": no answer from the server. */
  trouble: "offline" | SaveStatus | null;
  /** Who is typing on this phone, as far as known (see mayTypeCard). */
  typist: string | null;
  who: Who | null;
};

/** Older than this, waiting holes are compared with the server's before they are sent. */
export const STALE_AFTER_MS = 8000;
const SEND_AFTER_MS = 700;

export function cellKey(registrationId: string, hole: number) {
  return `${registrationId}:${hole}`;
}

export function splitKey(key: string) {
  const at = key.lastIndexOf(":");
  return { hole: Number(key.slice(at + 1)), registrationId: key.slice(0, at) };
}

export function sameCell(a: HoleCell | null | undefined, b: HoleCell | null | undefined) {
  return (a?.strokes ?? null) === (b?.strokes ?? null) && Boolean(a?.pickup) === Boolean(b?.pickup);
}

export function cellOf(card: CardHoles | undefined, hole: number): HoleCell {
  return { pickup: Boolean(card?.pickups[hole - 1]), strokes: card?.strokes[hole - 1] ?? null };
}

/** The card after one hole was saved: it has to be handed in and signed again. */
function withCell(card: GroupCard, hole: number, cell: HoleCell): GroupCard {
  const strokes = [...card.strokes];
  const pickups = [...card.pickups];
  strokes[hole - 1] = cell.strokes;
  pickups[hole - 1] = cell.pickup;
  return { ...card, handedIn: false, markerConfirmed: false, pickups, playerConfirmed: false, strokes };
}

/** Not signed in: does this phone still have to say who is typing? */
export function needsWho(group: GroupNow, who: Who | null) {
  if (!asksWhoTypes(group)) return false;
  if (!who || !group.cards.some((card) => card.registrationId === who.registrationId)) return true;
  return group.mode === "one" && who.registrationId !== group.scorer;
}

/**
 * Holes that waited for signal, against what the others entered meanwhile. A hole somebody else
 * changed after this phone's tap keeps their value (`overruled`, to be told to the player); all
 * others are sent. The database keeps one time per card, not per hole, so "after" is judged on the
 * card.
 */
export function settlePending(pending: Record<string, PendingCell>, group: Pick<GroupNow, "cards" | "now">, phoneNow: number) {
  const offset = Date.parse(group.now) - phoneNow;
  const keep: Record<string, PendingCell> = {};
  const overruled: Overruled[] = [];
  for (const [key, cell] of Object.entries(pending)) {
    const { hole, registrationId } = splitKey(key);
    const card = group.cards.find((item) => item.registrationId === registrationId);
    const theirs = cellOf(card, hole);
    // Not in this group any more, or already what the server has.
    if (!card || sameCell(theirs, cell)) continue;
    const changedMeanwhile = Boolean(cell.base) && !sameCell(theirs, cell.base);
    const theirsAt = card.updatedAt ? Date.parse(card.updatedAt) : Number.NaN;
    if (card.verified || (changedMeanwhile && cell.at !== undefined && theirsAt > cell.at + offset)) {
      overruled.push({ hole, mine: { pickup: cell.pickup, strokes: cell.strokes }, registrationId, theirs });
    } else {
      keep[key] = cell;
    }
  }
  return { overruled, pending: keep };
}

/** Holes kept in the phone's storage: only well-formed ones of players on this page. */
export function readStoredPending(text: string | null, known: (registrationId: string) => boolean): Record<string, PendingCell> {
  const stored = parseJson(text);
  if (!stored || Array.isArray(stored)) return {};
  const kept: Record<string, PendingCell> = {};
  for (const [key, value] of Object.entries(stored)) {
    const { hole, registrationId } = splitKey(key);
    const cell = readCell(value);
    if (!cell || !Number.isInteger(hole) || hole < 1 || hole > HOLES || !known(registrationId)) continue;
    const { at, base } = value as { at?: unknown; base?: unknown };
    const shown = readCell(base);
    kept[key] = { ...cell, ...(typeof at === "number" ? { at } : {}), ...(shown ? { base: shown } : {}) };
  }
  return kept;
}

function parseJson(text: string | null): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text ?? "null");
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readCell(value: unknown): HoleCell | null {
  if (!value || typeof value !== "object") return null;
  const { pickup, strokes } = value as { pickup?: unknown; strokes?: unknown };
  const number = strokes === null || strokes === undefined ? null : Number(strokes);
  if (number !== null && (!Number.isInteger(number) || number < 1 || number > 20)) return null;
  return { pickup: number === null && pickup === true, strokes: number };
}

function readWho(text: string | null): Who | null {
  const { pin, registrationId } = parseJson(text) ?? {};
  return typeof pin === "string" && typeof registrationId === "string" ? { pin, registrationId } : null;
}

/** The phone's storage, or nothing where the browser refuses it. */
export type SyncStorage = { read: (key: string) => string | null; write: (key: string, value: string | null) => void };

export type GroupSync = ReturnType<typeof createGroupSync>;

export function createGroupSync({
  clock = Date.now,
  group,
  load,
  me,
  save,
  storage,
  storageId,
}: {
  clock?: () => number;
  group: GroupNow;
  /** The group as it is now, or why there is none; null = could not be read. */
  load?: () => Promise<GroupNow | SaveStatus | null>;
  /** Signed in: who is typing is known, so nothing is asked. */
  me?: string;
  save: (input: SaveInput) => Promise<{ group?: GroupNow | null; status: SaveStatus }>;
  storage: SyncStorage;
  storageId: string;
}) {
  const pendingKey = `peagc-live:${storageId}`;
  const whoKey = `peagc-scorer:${storageId}`;
  const listeners = new Set<() => void>();
  let state = complete({ group, overruled: [], pending: {}, saving: false, trouble: null, who: null });
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function complete(basis: Omit<SyncState, "asking" | "typist">): SyncState {
    const asking = !me && needsWho(basis.group, basis.who);
    return { ...basis, asking, typist: me ?? (asking ? null : (basis.who?.registrationId ?? null)) };
  }

  function set(next: Partial<Omit<SyncState, "asking" | "typist">>) {
    const before = state;
    state = complete({ ...state, ...next });
    if (state.pending !== before.pending) storage.write(pendingKey, Object.keys(state.pending).length ? JSON.stringify(state.pending) : null);
    if (state.who !== before.who) storage.write(whoKey, state.who ? JSON.stringify(state.who) : null);
    listeners.forEach((listener) => listener());
  }

  /** What is still waiting once `cell` is on the server. */
  function sent(key: string, cell: PendingCell) {
    const rest = { ...state.pending };
    // Tapped again while this one was on its way: the newer tap still has to go, on top of this value.
    if (rest[key] !== cell) rest[key] = { ...rest[key], base: { pickup: cell.pickup, strokes: cell.strokes } };
    else delete rest[key];
    return rest;
  }

  /** The next hole this phone may send, that was not tried in this round. */
  function next(tried: Set<PendingCell>) {
    if (!state.group.open) return undefined;
    return Object.entries(state.pending).find(([key, cell]) => !tried.has(cell) && mayTypeCard(state.group, state.typist, splitKey(key).registrationId));
  }

  /** false = stop here, the rest would get the same answer. */
  async function sendOne(key: string, cell: PendingCell) {
    const { hole, registrationId } = splitKey(key);
    const who = !me && asksWhoTypes(state.group) && state.who ? { who: state.who } : {};
    const answer = await save({ hole, pickup: cell.pickup, registrationId, strokes: cell.strokes, ...who });
    const fresh = answer.group ?? state.group;
    if (answer.status === "saved") {
      const cards = answer.group ? fresh.cards : fresh.cards.map((card) => (card.registrationId === registrationId ? withCell(card, hole, cell) : card));
      set({ group: { ...fresh, cards }, pending: sent(key, cell), trouble: null });
      return true;
    }
    if (finalRefusals.has(answer.status)) {
      const card = fresh.cards.find((item) => item.registrationId === registrationId);
      const theirs = cellOf(card, hole);
      const refused = !card || sameCell(theirs, cell) ? [] : [{ hole, mine: cell, registrationId, theirs }];
      set({ group: fresh, overruled: [...state.overruled, ...refused], pending: sent(key, cell), trouble: null });
      return true;
    }
    set({ group: fresh, trouble: answer.status === "failed" ? "offline" : answer.status, ...(asksAgain(answer.status) ? { who: null } : {}) });
    return answer.status === "not-allowed";
  }

  /** Sends what is waiting. `fresh`: first look at what the others entered. */
  async function sync(fresh = false) {
    if (running) return;
    const waited = Object.values(state.pending).some((cell) => clock() - (cell.at ?? 0) > STALE_AFTER_MS);
    const look = load && (fresh || waited);
    if (!look && !next(new Set())) return;
    running = true;
    set({ saving: true });
    try {
      if (look) {
        const now = await load();
        if (!now) throw new Error("no answer");
        if (typeof now === "string") return set({ trouble: now });
        const settled = settlePending(state.pending, now, clock());
        const same = Object.keys(settled.pending).length === Object.keys(state.pending).length;
        set({ group: now, overruled: [...state.overruled, ...settled.overruled], pending: same ? state.pending : settled.pending, trouble: null });
      }
      const tried = new Set<PendingCell>();
      for (let entry = next(tried); entry; entry = next(tried)) {
        tried.add(entry[1]);
        if (!(await sendOne(entry[0], entry[1]))) break;
      }
    } catch {
      set({ trouble: "offline" });
    } finally {
      running = false;
      set({ saving: false });
    }
  }

  return {
    /** A hole changed on this phone. It goes to the server a moment after the last tap. */
    change(registrationId: string, hole: number, cell: HoleCell) {
      const key = cellKey(registrationId, hole);
      const card = state.group.cards.find((item) => item.registrationId === registrationId);
      const base = state.pending[key]?.base ?? cellOf(card, hole);
      set({ overruled: [], pending: { ...state.pending, [key]: { ...cell, at: clock(), base } } });
      clearTimeout(timer);
      timer = setTimeout(() => void sync(), SEND_AFTER_MS);
    },
    dismiss: () => set({ overruled: [] }),
    getState: () => state,
    /** Holes and name left on this phone from before (no signal, page closed). */
    restore() {
      const known = (registrationId: string) => state.group.cards.some((card) => card.registrationId === registrationId);
      set({ pending: { ...readStoredPending(storage.read(pendingKey), known), ...state.pending }, who: me ? null : readWho(storage.read(whoKey)) });
    },
    /** `why`: the reason the server gave for asking again. */
    setWho(who: Who | null, why: SaveStatus | null = null) {
      set({ trouble: why, who });
      void sync();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    sync,
    /** The group from another answer (a card handed in or signed). */
    take: (now: GroupNow) => set({ group: now }),
  };
}

/** What to show for a hole: the tap still waiting on this phone, else what the server has. */
export function shownCell(state: Pick<SyncState, "group" | "pending">, registrationId: string, hole: number): HoleCell {
  return state.pending[cellKey(registrationId, hole)] ?? cellOf(state.group.cards.find((card) => card.registrationId === registrationId), hole);
}

/** "5", "เก็บลูก" or "ว่าง": a hole's value inside a sentence. */
export function cellText(cell: HoleCell) {
  if (cell.strokes !== null) return String(cell.strokes);
  return cell.pickup ? "เก็บลูก" : "ว่าง";
}

/** "3, 4 และ 7" */
export function listHoles(holes: number[]) {
  if (holes.length < 2) return holes.join("");
  return `${holes.slice(0, -1).join(", ")} และ ${holes.at(-1)}`;
}
