// The cards of one pairing group, from the first hole to confirmed. Pure: the group's score page, the
// staff progress list and the entrant's own page read a card the same way the database does
// (sign_group_cards and confirm_group_cards), so no page offers a step the database would refuse.

import { HOLES } from "./engine";

export type CardHoles = { pickups: boolean[]; strokes: (number | null)[] };

export type GroupCard = CardHoles & {
  /** The newest handed-in or staff-entered card, if any. */
  entryId: string | null;
  /** That card has 18 holes and no hole changed since: it can be signed. */
  handedIn: boolean;
  markerConfirmed: boolean;
  playerConfirmed: boolean;
  registrationId: string;
  /** Last change on a phone, null before the first hole. */
  updatedAt: string | null;
  /** Confirmed by the player and a marker, or by staff: final. */
  verified: boolean;
};

// ---------- who types the scores ----------

/** competitions.scorer_mode */
export type ScorerMode = "group" | "one" | "own";

export const scorerModeLabels: Record<ScorerMode, string> = {
  group: "ทุกคนในก๊วนลงให้กันได้",
  one: "ก๊วนละ 1 คน ลงให้ทั้งก๊วน",
  own: "ต่างคนต่างลงของตัวเอง",
};

export function parseScorerMode(value: unknown): ScorerMode {
  return value === "one" || value === "own" ? value : "group";
}

/** `scorer`: the person named for this group in mode "one"; null = nobody named, works like "group". */
export type ScorerRule = { mode: ScorerMode; scorer: string | null };

/** On a group's link nobody is signed in, so these two ways first ask who is typing. */
export function asksWhoTypes(rule: ScorerRule) {
  return rule.mode === "own" || (rule.mode === "one" && rule.scorer !== null);
}

/** May `who` type this card? The same rule as _may_keep_score in the database. */
export function mayTypeCard(rule: ScorerRule, who: string | null, registrationId: string) {
  if (rule.mode === "own") return who === registrationId;
  if (rule.mode === "one" && rule.scorer) return who === rule.scorer;
  return true;
}

/** Every card of the group, only their own, or none because somebody else was named. */
export type CardsToType = "all" | "none" | "own";

export function cardsToType(rule: ScorerRule, me: string): CardsToType {
  if (rule.mode === "own") return "own";
  return mayTypeCard(rule, me, me) ? "all" : "none";
}

/**
 * The group as the server has it now. Every answer to a phone carries it, so a phone shows what the
 * others entered without asking all the time.
 */
export type GroupNow = ScorerRule & {
  cards: GroupCard[];
  /** Server time: a phone's own clock may be off. */
  now: string;
  /** Holes can be saved: event day, scoring running, link on. */
  open: boolean;
  /** After ten wrong phone digits the group's link takes none until then. */
  pinLockedUntil: string | null;
};

// ---------- one card ----------

/** Holes with strokes or a pickup. */
export function filledHoles(card: CardHoles | null | undefined) {
  if (!card) return 0;
  return Array.from({ length: HOLES }, (_, i) => card.strokes[i] != null || Boolean(card.pickups[i])).filter(Boolean).length;
}

/** Hole numbers (1-18) still without strokes or a pickup. */
export function openHoles(card: CardHoles) {
  return Array.from({ length: HOLES }, (_, i) => i + 1).filter((hole) => card.strokes[hole - 1] == null && !card.pickups[hole - 1]);
}

type EntryRow = CardHoles & { id: string };

/**
 * What counts for one player right now. Holes typed since the last hand-in are on the working card;
 * otherwise the newest card counts, also one staff entered after the group handed theirs in.
 */
export function groupCard(input: {
  confirmations?: { marker: boolean; player: boolean };
  latest?: EntryRow;
  registrationId: string;
  /** The confirmed card, when there is one. */
  verified?: EntryRow;
  working?: CardHoles & { submittedEntryId: string | null; updatedAt?: string | null };
}): GroupCard {
  const { confirmations, latest, registrationId, verified, working } = input;
  const changed = Boolean(working && !working.submittedEntryId);
  const source = verified ?? (changed ? working : (latest ?? working));
  const holes: CardHoles = {
    pickups: Array.from({ length: HOLES }, (_, i) => source?.strokes[i] == null && Boolean(source?.pickups[i])),
    strokes: Array.from({ length: HOLES }, (_, i) => source?.strokes[i] ?? null),
  };
  const handedIn = !verified && !changed && Boolean(latest) && filledHoles(holes) === HOLES;
  return {
    ...holes,
    entryId: verified?.id ?? latest?.id ?? null,
    handedIn,
    markerConfirmed: Boolean(verified) || (handedIn && Boolean(confirmations?.marker)),
    playerConfirmed: Boolean(verified) || (handedIn && Boolean(confirmations?.player)),
    registrationId,
    updatedAt: working?.updatedAt ?? null,
    verified: Boolean(verified),
  };
}

export type CardStage = "empty" | "playing" | "ready" | "signing" | "confirmed";

export const cardStageLabels: Record<CardStage, string> = {
  confirmed: "ยืนยันแล้ว",
  empty: "ยังไม่มีสกอร์",
  playing: "กำลังเล่น",
  ready: "ครบ 18 หลุม ยังไม่ส่งการ์ด",
  signing: "ส่งการ์ดแล้ว รอเซ็น",
};

export function cardStage(card: Pick<GroupCard, "handedIn" | "verified"> & CardHoles): CardStage {
  if (card.verified) return "confirmed";
  if (card.handedIn) return "signing";
  const filled = filledHoles(card);
  if (!filled) return "empty";
  return filled === HOLES ? "ready" : "playing";
}

// ---------- signatures ----------

export type SignState =
  /** The card is final. */
  | "confirmed"
  /** This person signed; the card waits for somebody else's signature. */
  | "signed"
  | "missing"
  /** No phone number to check against: staff confirm this card. */
  | "no-phone"
  /** The card is not handed in yet. */
  | "not-ready";

export type GroupSigning = {
  /** Whose signature would still add something now. */
  canSign: string[];
  /** Every card of the group is confirmed. */
  done: boolean;
  /** Cards the link can never finish, because too few people have a phone number on record. */
  needsStaff: string[];
  states: Record<string, SignState>;
};

/**
 * One signature confirms the signer's own card and vouches for the others handed in so far. A card
 * is final with its owner's signature and one from somebody else.
 */
export function groupSigning(cards: GroupCard[], hasPhone: (registrationId: string) => boolean): GroupSigning {
  const waiting = cards.filter((card) => card.handedIn && !card.verified);
  const signers = cards.map((card) => card.registrationId).filter(hasPhone);
  const stateOf = (card: GroupCard): SignState => {
    if (card.verified) return "confirmed";
    if (!card.handedIn) return "not-ready";
    if (card.playerConfirmed) return "signed";
    return hasPhone(card.registrationId) ? "missing" : "no-phone";
  };
  return {
    canSign: signers.filter((id) => waiting.some((card) => (card.registrationId === id ? !card.playerConfirmed : !card.markerConfirmed))),
    done: cards.length > 0 && cards.every((card) => card.verified),
    needsStaff: waiting
      .filter(
        (card) =>
          (!card.playerConfirmed && !hasPhone(card.registrationId)) || (!card.markerConfirmed && !signers.some((id) => id !== card.registrationId)),
      )
      .map((card) => card.registrationId),
    states: Object.fromEntries(cards.map((card) => [card.registrationId, stateOf(card)])),
  };
}

// ---------- progress for staff ----------

export type GroupStage = "nobody" | "not_started" | "playing" | "signing" | "confirmed";

export const groupStageLabels: Record<GroupStage, string> = {
  confirmed: "ยืนยันครบแล้ว",
  nobody: "ยังไม่มีผู้เล่น",
  not_started: "ยังไม่เริ่ม",
  playing: "กำลังเล่น",
  signing: "รอยืนยันการ์ด",
};

export type GroupProgress = {
  /** Cards "ยืนยันทั้งก๊วน" would confirm now. */
  confirmable: number;
  confirmed: number;
  filled: number;
  handedIn: number;
  holes: number;
  players: number;
  signed: number;
  stage: GroupStage;
};

export function groupProgress(cards: GroupCard[]): GroupProgress {
  const count = (test: (card: GroupCard) => boolean) => cards.filter(test).length;
  const filled = cards.reduce((sum, card) => sum + filledHoles(card), 0);
  const confirmed = count((card) => card.verified);
  const handedIn = count((card) => card.verified || card.handedIn);
  const stage: GroupStage = !cards.length
    ? "nobody"
    : confirmed === cards.length
      ? "confirmed"
      : handedIn === cards.length
        ? "signing"
        : filled
          ? "playing"
          : "not_started";
  return {
    confirmable: count((card) => card.handedIn && !card.verified),
    confirmed,
    filled,
    handedIn,
    holes: cards.length * HOLES,
    players: cards.length,
    signed: count((card) => card.playerConfirmed),
    stage,
  };
}

/** Same rule as the database: at least nine digits once separators and +66 are gone. */
export function phoneCanSign(phones: (string | null | undefined)[]) {
  return phones.some((phone) => {
    const digits = (phone ?? "").replace(/\D/g, "");
    return (/^66\d{9}$/.test(digits) ? digits.length - 1 : digits.length) >= 9;
  });
}
