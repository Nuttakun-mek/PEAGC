import { describe, expect, it } from "vitest";

import {
  type GroupCard,
  type ScorerRule,
  asksWhoTypes,
  cardStage,
  cardsToType,
  filledHoles,
  groupCard,
  groupProgress,
  groupSigning,
  mayTypeCard,
  openHoles,
  parseScorerMode,
  phoneCanSign,
} from "@/lib/scoring/group-card";

const none = Array.from({ length: 18 }, () => false);
const full = Array.from({ length: 18 }, () => 4 as number | null);
const upTo = (holes: number) => Array.from({ length: 18 }, (_, i) => (i < holes ? 4 : null));

function card(id: string, extra: Partial<GroupCard> = {}): GroupCard {
  return {
    entryId: `entry-${id}`,
    handedIn: true,
    markerConfirmed: false,
    pickups: none,
    playerConfirmed: false,
    registrationId: id,
    strokes: full,
    updatedAt: null,
    verified: false,
    ...extra,
  };
}
const everybody = () => true;

describe("who types the scores", () => {
  const typed = (rule: ScorerRule, who: string | null) => ["a", "b"].filter((id) => mayTypeCard(rule, who, id));

  it("lets everybody type every card, one named person, or each their own", () => {
    expect(typed({ mode: "group", scorer: null }, null)).toEqual(["a", "b"]);
    expect(typed({ mode: "one", scorer: "b" }, "b")).toEqual(["a", "b"]);
    expect(typed({ mode: "one", scorer: "b" }, "a")).toEqual([]);
    expect(typed({ mode: "own", scorer: null }, "a")).toEqual(["a"]);
    expect(typed({ mode: "own", scorer: null }, null)).toEqual([]);
  });

  it("tells a player what is theirs to type", () => {
    const rules: ScorerRule[] = [{ mode: "group", scorer: null }, { mode: "own", scorer: null }, { mode: "one", scorer: "a" }, { mode: "one", scorer: "b" }, { mode: "one", scorer: null }];
    expect(rules.map((rule) => cardsToType(rule, "a"))).toEqual(["all", "own", "all", "none", "all"]);
  });

  it("works like before while nobody is named", () => {
    expect(typed({ mode: "one", scorer: null }, null)).toEqual(["a", "b"]);
    expect(asksWhoTypes({ mode: "one", scorer: null })).toBe(false);
    expect(asksWhoTypes({ mode: "one", scorer: "a" })).toBe(true);
    expect(asksWhoTypes({ mode: "own", scorer: null })).toBe(true);
    expect([parseScorerMode("own"), parseScorerMode("x"), parseScorerMode(undefined)]).toEqual(["own", "group", "group"]);
  });
});

describe("groupCard", () => {
  it("shows the working card while it has holes nobody handed in yet", () => {
    const result = groupCard({
      latest: { id: "e1", pickups: none, strokes: full },
      registrationId: "a",
      working: { pickups: none, strokes: upTo(5), submittedEntryId: null, updatedAt: "2026-12-30T03:00:00Z" },
    });
    expect(result.handedIn).toBe(false);
    expect(filledHoles(result)).toBe(5);
    expect(result.updatedAt).toBe("2026-12-30T03:00:00Z");
    expect(cardStage(result)).toBe("playing");
  });

  it("is handed in once the newest card is complete and nothing changed since", () => {
    const result = groupCard({
      confirmations: { marker: false, player: true },
      latest: { id: "e1", pickups: none, strokes: full },
      registrationId: "a",
      working: { pickups: none, strokes: full, submittedEntryId: "e1" },
    });
    expect(result).toMatchObject({ entryId: "e1", handedIn: true, markerConfirmed: false, playerConfirmed: true });
    expect(cardStage(result)).toBe("signing");
  });

  it("takes the card staff entered after the group handed theirs in", () => {
    const corrected = full.map((value, i) => (i === 0 ? 6 : value));
    const result = groupCard({
      latest: { id: "e2", pickups: none, strokes: corrected },
      registrationId: "a",
      working: { pickups: none, strokes: full, submittedEntryId: "e1" },
    });
    expect(result.strokes[0]).toBe(6);
    expect(result.handedIn).toBe(true);
  });

  it("cannot be signed while holes are missing, even when staff entered it", () => {
    const result = groupCard({ latest: { id: "e1", pickups: none, strokes: upTo(17) }, registrationId: "a" });
    expect(result.handedIn).toBe(false);
    expect(openHoles(result)).toEqual([18]);
  });

  it("drops signatures of a card that was changed afterwards", () => {
    const result = groupCard({
      confirmations: { marker: true, player: true },
      latest: { id: "e1", pickups: none, strokes: full },
      registrationId: "a",
      working: { pickups: none, strokes: full, submittedEntryId: null },
    });
    expect(result).toMatchObject({ markerConfirmed: false, playerConfirmed: false });
    expect(cardStage(result)).toBe("ready");
  });

  it("shows the confirmed card whatever came later", () => {
    const result = groupCard({
      latest: { id: "e2", pickups: none, strokes: upTo(3) },
      registrationId: "a",
      verified: { id: "e1", pickups: none, strokes: full },
    });
    expect(result).toMatchObject({ entryId: "e1", handedIn: false, markerConfirmed: true, playerConfirmed: true, verified: true });
    expect(cardStage(result)).toBe("confirmed");
  });

  it("counts a pickup as an entered hole, and starts empty", () => {
    const pickups = none.map((_, i) => i === 17);
    expect(filledHoles({ pickups, strokes: upTo(17) })).toBe(18);
    expect(cardStage(groupCard({ registrationId: "a" }))).toBe("empty");
  });
});

describe("groupSigning", () => {
  it("asks everybody whose card is handed in", () => {
    const result = groupSigning([card("a"), card("b")], everybody);
    expect(result).toMatchObject({ canSign: ["a", "b"], done: false, needsStaff: [] });
    expect(result.states).toEqual({ a: "missing", b: "missing" });
  });

  it("says who signed and who is still missing", () => {
    const result = groupSigning([card("a", { playerConfirmed: true }), card("b", { markerConfirmed: true }), card("c", { markerConfirmed: true })], everybody);
    expect(result.states).toEqual({ a: "signed", b: "missing", c: "missing" });
    expect(result.canSign).toEqual(["b", "c"]);
  });

  it("asks for a second signature when a card came in after the others had signed", () => {
    const result = groupSigning([card("a", { verified: true }), card("b", { playerConfirmed: true })], everybody);
    expect(result.states).toEqual({ a: "confirmed", b: "signed" });
    expect(result.canSign).toEqual(["a"]);
  });

  it("sends cards nobody can sign to staff", () => {
    const noPhone = groupSigning([card("a"), card("b", { markerConfirmed: true })], (id) => id === "a");
    expect(noPhone.states).toEqual({ a: "missing", b: "no-phone" });
    // b cannot sign their own card, and nobody but b could vouch for a.
    expect(noPhone.needsStaff).toEqual(["a", "b"]);
    expect(groupSigning([card("a")], everybody).needsStaff).toEqual(["a"]);
  });

  it("knows which cards are not handed in, and when all is done", () => {
    const early = groupSigning([card("a"), card("b", { entryId: null, handedIn: false, strokes: upTo(4) })], everybody);
    expect(early.states).toEqual({ a: "missing", b: "not-ready" });
    expect(groupSigning([card("a", { verified: true }), card("b", { verified: true })], everybody)).toMatchObject({ canSign: [], done: true });
    expect(groupSigning([], everybody).done).toBe(false);
  });
});

describe("groupProgress", () => {
  it("adds up holes, handed-in, signed and confirmed cards", () => {
    const progress = groupProgress([
      card("a", { markerConfirmed: true, playerConfirmed: true, verified: true }),
      card("b", { playerConfirmed: true }),
      card("c", { handedIn: false, strokes: upTo(9) }),
    ]);
    expect(progress).toEqual({ confirmable: 1, confirmed: 1, filled: 45, handedIn: 2, holes: 54, players: 3, signed: 2, stage: "playing" });
  });

  it("names the stage of the group", () => {
    const empty = { handedIn: false, strokes: upTo(0) };
    expect(groupProgress([]).stage).toBe("nobody");
    expect(groupProgress([card("a", empty)]).stage).toBe("not_started");
    expect(groupProgress([card("a"), card("b", { verified: true })]).stage).toBe("signing");
    expect(groupProgress([card("a", { verified: true })]).stage).toBe("confirmed");
  });
});

describe("phoneCanSign", () => {
  it("needs at least nine digits on one of the numbers", () => {
    expect(phoneCanSign([null, "081-234-5678"])).toBe(true);
    expect(phoneCanSign(["+66 81 234 5678"])).toBe(true);
    expect(phoneCanSign(["12345", "", null])).toBe(false);
  });
});
