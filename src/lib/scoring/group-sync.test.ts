import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GroupCard, GroupNow } from "@/lib/scoring/group-card";
import {
  type SaveInput,
  type SaveStatus,
  type SyncStorage,
  cellKey,
  cellText,
  createGroupSync,
  listHoles,
  needsWho,
  readStoredPending,
  sameCell,
  settlePending,
  shownCell,
  splitKey,
} from "@/lib/scoring/group-sync";

const blank = Array.from({ length: 18 }, () => null as number | null);
function card(id: string, strokes: Record<number, number> = {}, extra: Partial<GroupCard> = {}): GroupCard {
  return {
    entryId: null,
    handedIn: false,
    markerConfirmed: false,
    pickups: blank.map(() => false),
    playerConfirmed: false,
    registrationId: id,
    strokes: blank.map((_, i) => strokes[i + 1] ?? null),
    updatedAt: null,
    verified: false,
    ...extra,
  };
}
const at = Date.parse("2026-12-30T03:00:00Z");
const group = (cards: GroupCard[], extra: Partial<GroupNow> = {}): GroupNow => ({
  cards,
  mode: "group",
  now: new Date(Date.now()).toISOString(),
  open: true,
  pinLockedUntil: null,
  scorer: null,
  ...extra,
});
const cell = (strokes: number | null, pickup = false) => ({ pickup, strokes });

describe("cells", () => {
  it("keeps player and hole in the key", () => {
    expect(splitKey(cellKey("a-b:c", 12))).toEqual({ hole: 12, registrationId: "a-b:c" });
  });

  it("compares strokes and pickups", () => {
    expect(sameCell(cell(4), cell(4))).toBe(true);
    expect(sameCell(cell(null, true), cell(null))).toBe(false);
    expect(sameCell(undefined, cell(null))).toBe(true);
  });

  it("writes a hole's value and a list of holes", () => {
    expect([cellText(cell(5)), cellText(cell(null, true)), cellText(cell(null))]).toEqual(["5", "เก็บลูก", "ว่าง"]);
    expect([listHoles([]), listHoles([3]), listHoles([3, 4, 7])]).toEqual(["", "3", "3, 4 และ 7"]);
  });
});

describe("settlePending", () => {
  const now = (time: number, cards: GroupCard[]) => ({ cards, now: new Date(time).toISOString() });

  it("sends a hole nobody else touched", () => {
    const pending = { "a:3": { ...cell(5), at, base: cell(null) } };
    expect(settlePending(pending, now(at, [card("a", { 1: 4 }, { updatedAt: "2026-12-30T04:00:00Z" })]), at)).toEqual({ overruled: [], pending });
  });

  it("keeps the newer value somebody else entered, and says so", () => {
    const pending = { "a:3": { ...cell(5), at, base: cell(null) } };
    const later = card("a", { 3: 6 }, { updatedAt: new Date(at + 60_000).toISOString() });
    expect(settlePending(pending, now(at + 120_000, [later]), at + 120_000)).toEqual({
      overruled: [{ hole: 3, mine: cell(5), registrationId: "a", theirs: cell(6) }],
      pending: {},
    });
  });

  it("sends its own value when that is the newer one", () => {
    const pending = { "a:3": { ...cell(5), at, base: cell(null) } };
    const earlier = card("a", { 3: 6 }, { updatedAt: new Date(at - 60_000).toISOString() });
    expect(settlePending(pending, now(at, [earlier]), at).pending).toEqual(pending);
  });

  it("allows for a phone whose clock is wrong", () => {
    // The phone is ten minutes ahead: its tap at 03:10 phone time really happened at 03:00.
    const pending = { "a:3": { ...cell(5), at: at + 10 * 60_000, base: cell(null) } };
    const later = card("a", { 3: 6 }, { updatedAt: new Date(at + 30_000).toISOString() });
    expect(settlePending(pending, now(at + 60_000, [later]), at + 11 * 60_000).overruled).toHaveLength(1);
  });

  it("drops what the server already has, players who left the group, and confirmed cards", () => {
    const pending = { "a:1": { ...cell(4), at }, "b:2": { ...cell(3), at }, "gone:1": { ...cell(4), at } };
    const result = settlePending(pending, now(at, [card("a", { 1: 4 }), card("b", { 2: 5 }, { verified: true })]), at);
    expect(result.pending).toEqual({});
    expect(result.overruled.map((item) => item.registrationId)).toEqual(["b"]);
  });

  it("still sends holes stored without a time", () => {
    const pending = { "a:3": cell(5) };
    expect(settlePending(pending, now(at, [card("a", { 3: 6 }, { updatedAt: "2026-12-30T05:00:00Z" })]), at).pending).toEqual(pending);
  });
});

describe("readStoredPending", () => {
  const known = (id: string) => id === "a";

  it("reads today's and older storage", () => {
    const text = JSON.stringify({ "a:1": { pickup: false, strokes: 4 }, "a:2": { at: 5, base: { pickup: false, strokes: null }, pickup: true, strokes: null } });
    expect(readStoredPending(text, known)).toEqual({ "a:1": cell(4), "a:2": { ...cell(null, true), at: 5, base: cell(null) } });
  });

  it("ignores damaged entries and other players", () => {
    const text = JSON.stringify({ "a:1": { strokes: 99 }, "a:19": { strokes: 4 }, "a:3": "4", "b:1": { strokes: 4 } });
    expect(readStoredPending(text, known)).toEqual({});
    expect(["{broken", "[1]", null].map((bad) => readStoredPending(bad, known))).toEqual([{}, {}, {}]);
  });
});

describe("needsWho", () => {
  const cards = [card("a"), card("b")];
  const who = { pin: "1234", registrationId: "a" };

  it("asks only where not everybody may type every card", () => {
    expect(needsWho(group(cards), null)).toBe(false);
    expect(needsWho(group(cards, { mode: "one" }), null)).toBe(false);
    expect(needsWho(group(cards, { mode: "own" }), null)).toBe(true);
    expect(needsWho(group(cards, { mode: "own" }), who)).toBe(false);
  });

  it("asks again when somebody else is named, or the person left the group", () => {
    expect(needsWho(group(cards, { mode: "one", scorer: "a" }), who)).toBe(false);
    expect(needsWho(group(cards, { mode: "one", scorer: "b" }), who)).toBe(true);
    expect(needsWho(group([card("b")], { mode: "own" }), who)).toBe(true);
  });
});

describe("createGroupSync", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: at });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function phone(start: GroupNow, answers: (SaveStatus | Error)[] = [], extra: { load?: () => Promise<GroupNow | SaveStatus | null>; me?: string; stored?: Record<string, string> } = {}) {
    const stored = new Map(Object.entries(extra.stored ?? {}));
    const storage: SyncStorage = {
      read: (key) => stored.get(key) ?? null,
      write: (key, value) => void (value === null ? stored.delete(key) : stored.set(key, value)),
    };
    const sends: SaveInput[] = [];
    const save = vi.fn(async (input: SaveInput) => {
      sends.push(input);
      const answer = answers.shift() ?? "saved";
      if (answer instanceof Error) throw answer;
      return { status: answer };
    });
    const sync = createGroupSync({ group: start, load: extra.load, me: extra.me, save, storage, storageId: "g1" });
    return { save, sends, stored, sync };
  }
  const settle = () => vi.advanceTimersByTimeAsync(1000);

  it("sends a hole once, a moment after the last tap", async () => {
    const { sends, stored, sync } = phone(group([card("a")]));
    sync.change("a", 1, cell(4));
    sync.change("a", 1, cell(5));
    expect(stored.get("peagc-live:g1")).toContain('"a:1"');
    expect(shownCell(sync.getState(), "a", 1)).toMatchObject(cell(5));
    await settle();
    expect(sends).toEqual([{ hole: 1, pickup: false, registrationId: "a", strokes: 5 }]);
    expect(sync.getState()).toMatchObject({ pending: {}, saving: false, trouble: null });
    expect(shownCell(sync.getState(), "a", 1)).toEqual(cell(5));
    expect(stored.size).toBe(0);
  });

  it("takes a card back from the signing step when a hole changes", async () => {
    const { sync } = phone(group([card("a", {}, { handedIn: true, playerConfirmed: true })]));
    sync.change("a", 1, cell(4));
    await settle();
    expect(sync.getState().group.cards[0]).toMatchObject({ handedIn: false, playerConfirmed: false });
  });

  it("also sends a tap made while the one before was on its way", async () => {
    const { save, sends, sync } = phone(group([card("a")]));
    save.mockImplementationOnce(async (input) => {
      sends.push(input);
      sync.change("a", 1, cell(6));
      return { status: "saved" };
    });
    sync.change("a", 1, cell(5));
    await settle();
    expect(sends.map((input) => input.strokes)).toEqual([5, 6]);
    expect(sync.getState().pending).toEqual({});
  });

  it("keeps holes on the phone without signal and sends them later", async () => {
    const { sends, stored, sync } = phone(group([card("a"), card("b")]), [new Error("offline")]);
    sync.change("a", 1, cell(4));
    sync.change("b", 1, cell(5));
    await settle();
    expect(sync.getState().trouble).toBe("offline");
    expect(Object.keys(sync.getState().pending)).toEqual(["a:1", "b:1"]);
    expect(stored.get("peagc-live:g1")).toBeDefined();
    await sync.sync();
    expect(sends).toHaveLength(3);
    expect(sync.getState()).toMatchObject({ pending: {}, trouble: null });
  });

  it("looks at the others' holes first after a while without signal", async () => {
    let server = group([card("a"), card("b")]);
    const { sends, sync } = phone(server, [new Error("offline")], { load: async () => server });
    sync.change("a", 1, cell(4));
    sync.change("b", 1, cell(5));
    await settle();
    server = group([card("a", { 1: 6 }, { updatedAt: new Date(at + 30_000).toISOString() }), card("b")], { now: new Date(at + 61_000).toISOString() });
    await vi.advanceTimersByTimeAsync(60_000);
    await sync.sync();
    // a's hole was changed by somebody else after this phone's tap; b's was not.
    expect(sends.slice(1).map((input) => input.registrationId)).toEqual(["b"]);
    expect(sync.getState().overruled).toEqual([{ hole: 1, mine: cell(4), registrationId: "a", theirs: cell(6) }]);
    expect(shownCell(sync.getState(), "a", 1)).toEqual(cell(6));
    sync.dismiss();
    expect(sync.getState().overruled).toEqual([]);
  });

  it("does not mistake its own save for somebody else's change", async () => {
    let server = group([card("a")]);
    const { save, sends, sync } = phone(server, [], { load: async () => server });
    save.mockImplementationOnce(async (input) => {
      sends.push(input);
      sync.change("a", 1, cell(6));
      return { status: "saved" };
    });
    save.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    sync.change("a", 1, cell(5));
    await settle();
    server = group([card("a", { 1: 5 }, { updatedAt: new Date(at + 20_000).toISOString() })], { now: new Date(at + 31_000).toISOString() });
    await vi.advanceTimersByTimeAsync(30_000);
    await sync.sync();
    expect(sync.getState()).toMatchObject({ overruled: [], pending: {} });
    expect(shownCell(sync.getState(), "a", 1)).toEqual(cell(6));
  });

  it.each(["who", "wrong-pin", "pin-locked", "no-phone", "not-allowed", "closed", "signed-out"] as const)("never loses a hole answered with %s", async (status) => {
    const { stored, sync } = phone(group([card("a")]), [status]);
    sync.change("a", 1, cell(4));
    await settle();
    expect(sync.getState().trouble).toBe(status);
    expect(sync.getState().pending["a:1"]).toMatchObject(cell(4));
    expect(stored.get("peagc-live:g1")).toBeDefined();
  });

  it("asks who is typing before anything goes, then sends the person along with every hole", async () => {
    const { sends, stored, sync } = phone(group([card("a"), card("b")], { mode: "own" }));
    expect(sync.getState()).toMatchObject({ asking: true, typist: null });
    sync.change("a", 1, cell(4));
    await settle();
    expect(sends).toEqual([]);
    sync.setWho({ pin: "1234", registrationId: "a" });
    expect(sync.getState()).toMatchObject({ asking: false, typist: "a" });
    await settle();
    expect(sends).toEqual([{ hole: 1, pickup: false, registrationId: "a", strokes: 4, who: { pin: "1234", registrationId: "a" } }]);
    expect(stored.get("peagc-scorer:g1")).toContain("1234");
  });

  it("forgets a wrong number, so it cannot lock the group by trying again and again", async () => {
    const start = group([card("a")], { mode: "own" });
    const { save, stored, sync } = phone(start, ["wrong-pin"], { stored: { "peagc-scorer:g1": JSON.stringify({ pin: "0000", registrationId: "a" }) } });
    sync.restore();
    sync.change("a", 1, cell(4));
    await settle();
    expect(sync.getState().who).toBeNull();
    expect(stored.has("peagc-scorer:g1")).toBe(false);
    await sync.sync();
    expect(save).toHaveBeenCalledTimes(1);
    expect(Object.keys(sync.getState().pending)).toEqual(["a:1"]);
  });

  it("keeps the holes of a card somebody else types now, and sends the rest", async () => {
    const { sends, sync } = phone(group([card("a"), card("b")]));
    sync.change("a", 1, cell(4));
    sync.change("b", 1, cell(5));
    sync.take(group([card("a"), card("b")], { mode: "own" }));
    sync.setWho({ pin: "1234", registrationId: "b" });
    await settle();
    expect(sends.map((input) => input.registrationId)).toEqual(["b"]);
    expect(Object.keys(sync.getState().pending)).toEqual(["a:1"]);
  });

  it("knows a signed-in player and asks nothing", async () => {
    const { sends, sync } = phone(group([card("a"), card("b")], { mode: "one", scorer: "a" }), [], { me: "a" });
    expect(sync.getState()).toMatchObject({ asking: false, typist: "a" });
    sync.change("b", 1, cell(5));
    await settle();
    expect(sends).toEqual([{ hole: 1, pickup: false, registrationId: "b", strokes: 5 }]);
  });

  it("lets go of a hole on a confirmed card and says what counts", async () => {
    const { sync } = phone(group([card("a", { 1: 3 })]), ["locked"]);
    sync.change("a", 1, cell(4));
    await settle();
    expect(sync.getState().pending).toEqual({});
    expect(sync.getState().overruled).toMatchObject([{ hole: 1, mine: cell(4), registrationId: "a", theirs: cell(3) }]);
  });

  it("keeps the holes when the link was replaced or the sign-in ran out, and says so", async () => {
    const replaced = phone(group([card("a")]), ["replaced"]);
    replaced.sync.change("a", 1, cell(4));
    await settle();
    expect(replaced.sync.getState()).toMatchObject({ pending: { "a:1": cell(4) }, trouble: "replaced" });

    const signedOut = phone(group([card("a")]), [], { load: async () => "signed-out", stored: { "peagc-live:g1": JSON.stringify({ "a:1": { strokes: 4 } }) } });
    signedOut.sync.restore();
    await signedOut.sync.sync(true);
    expect(signedOut.sends).toEqual([]);
    expect(signedOut.sync.getState()).toMatchObject({ pending: { "a:1": cell(4) }, saving: false, trouble: "signed-out" });
  });

  it("finds what an earlier visit left on the phone", async () => {
    const { sends, sync } = phone(group([card("a")]), [], { stored: { "peagc-live:g1": JSON.stringify({ "a:2": { pickup: true, strokes: null }, "x:1": { strokes: 4 } }) } });
    sync.restore();
    await sync.sync();
    expect(sends).toEqual([{ hole: 2, pickup: true, registrationId: "a", strokes: null }]);
  });
});
