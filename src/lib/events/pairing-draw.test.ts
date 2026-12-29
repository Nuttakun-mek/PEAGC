import { describe, expect, it } from "vitest";

import { withMoves } from "./pairing-board";
import { type DrawPlayer, type DrawSettings, groupSizesText, nextGroupSlot, planDraw, planFill } from "./pairing-draw";

const settings: DrawSettings = {
  firstTeeTime: "07:00",
  flights: "single",
  groupCount: 2,
  groupSize: 4,
  intervalMinutes: 8,
  mix: "balanced",
  separateDivisions: false,
  start: "one_tee",
};
const event = { divisions: ["ชาย", "หญิง"], ranges: [] };

/** m1..mN men and w1..wN women; the handicap rises with the number, they entered in that order. */
function field(men: number, women: number): DrawPlayer[] {
  const make = (prefix: string, division: string, count: number, offset: number) =>
    Array.from({ length: count }, (_, i) => ({
      createdAt: `2026-01-01T00:${String(offset + i).padStart(2, "0")}:00Z`,
      division,
      handicap: 5 + i * 2,
      id: `${prefix}${i + 1}`,
    }));
  return [...make("m", "ชาย", men, 0), ...make("w", "หญิง", women, 30)];
}

function draw(players: DrawPlayer[], changes: Partial<DrawSettings> = {}, forEvent: Parameters<typeof planDraw>[2] = event) {
  const plan = planDraw(players, { ...settings, ...changes }, forEvent);
  if ("error" in plan) throw new Error(plan.error);
  return plan.groups;
}

describe("planDraw", () => {
  it("seats everybody once, in groups of nearly the same size", () => {
    const groups = draw(field(9, 0));
    expect(groups.map((group) => group.playerIds.length)).toEqual([3, 3, 3]);
    expect(new Set(groups.flatMap((group) => group.playerIds)).size).toBe(9);
    expect(groups.map((group) => [group.group_no, group.tee_time, group.start_hole, group.capacity])).toEqual([
      [1, "07:00", 1, 4],
      [2, "07:08", 1, 4],
      [3, "07:16", 1, 4],
    ]);
  });

  it("mixes strong and weak players, or keeps similar ones together", () => {
    const spread = (mix: DrawSettings["mix"]) => {
      const players = field(16, 0);
      const handicap = new Map(players.map((player) => [player.id, player.handicap!]));
      const averages = draw(players, { mix }).map((group) => group.playerIds.reduce((sum, id) => sum + handicap.get(id)!, 0) / group.playerIds.length);
      return Math.max(...averages) - Math.min(...averages);
    };
    expect(spread("balanced")).toBe(0);
    expect(spread("handicap")).toBe(24);
  });

  it("follows the order of entering", () => {
    expect(draw(field(5, 0), { mix: "registration" }).map((group) => group.playerIds)).toEqual([["m1", "m2", "m3"], ["m4", "m5"]]);
  });

  it("makes empty groups for staff to fill, also before anybody entered", () => {
    const empty = draw([], { flights: "thirds", groupCount: 3, mix: "empty" });
    expect(empty.map((group) => [group.tee_time, group.capacity, group.flight, group.playerIds])).toEqual([["07:00", 4, null, []], ["07:08", 4, null, []], ["07:16", 4, null, []]]);
  });

  it("keeps divisions apart, in the event's order; people without one come last", () => {
    const players = [{ createdAt: "2026-01-01T00:00:00Z", division: "", handicap: null, id: "x" }, ...field(6, 3)];
    expect(draw(players, { mix: "registration", separateDivisions: true }).map((group) => group.playerIds)).toEqual([["m1", "m2", "m3"], ["m4", "m5", "m6"], ["w1", "w2", "w3"], ["x"]]);
    expect(draw(field(6, 3))).toHaveLength(3);
  });

  it("splits flights by handicap", () => {
    expect(draw(field(6, 0), { flights: "thirds", groupSize: 2 }).map((group) => [group.flight, [...group.playerIds].sort()])).toEqual([
      ["A", ["m1", "m2"]],
      ["B", ["m3", "m4"]],
      ["C", ["m5", "m6"]],
    ]);
    const ranges = [{ maxHandicap: 9, minHandicap: 0, name: "ต่ำ" }, { maxHandicap: 36, minHandicap: 9.1, name: "สูง" }];
    expect(draw(field(6, 0), { flights: "ranges" }, { ...event, ranges }).map((group) => group.flight)).toEqual(["ต่ำ", "สูง"]);
    expect(draw(field(4, 0))[0].flight).toBeNull();
  });

  it("starts on one hole, on two, or everywhere at once", () => {
    const places = (start: DrawSettings["start"]) => draw(field(16, 0), { start }).map((group) => `${group.tee_time}/${group.start_hole}`);
    expect(places("one_tee")).toEqual(["07:00/1", "07:08/1", "07:16/1", "07:24/1"]);
    expect(places("two_tees")).toEqual(["07:00/1", "07:00/10", "07:08/1", "07:08/10"]);
    expect(places("shotgun")).toEqual(["07:00/1", "07:00/2", "07:00/3", "07:00/4"]);
  });

  it("says what is wrong", () => {
    const error = (changes: Partial<DrawSettings>, players = field(4, 0)) => planDraw(players, { ...settings, ...changes }, event);
    expect(error({}, [])).toEqual({ error: "no-players" });
    expect(error({ groupSize: 9 })).toEqual({ error: "invalid-group-size" });
    expect(error({ firstTeeTime: "" })).toEqual({ error: "invalid-tee-time" });
    expect(error({ intervalMinutes: 0 })).toEqual({ error: "invalid-interval" });
    expect(error({ flights: "ranges" })).toEqual({ error: "no-flight-ranges" });
    expect(error({ groupSize: 1, start: "shotgun" }, field(29, 29))).toEqual({ error: "too-many-groups" });
    expect(error({ groupCount: 1e12, mix: "empty" })).toEqual({ error: "too-many-groups" });
    expect(error({ groupCount: Number.NaN, mix: "empty" })).toEqual({ error: "invalid-group-count" });
  });

  it("names the sizes", () => {
    expect(groupSizesText([3, 4, 3, 4, 4])).toBe("4 คน 3 ก๊วน · 3 คน 2 ก๊วน");
  });
});

describe("planFill", () => {
  const groups = [1, 2, 3, 4].map((no) => ({ capacity: 3, id: `g${no}`, no }));
  const place = (seats: Record<string, string | null>, players = field(6, 3)) => {
    const all = { ...Object.fromEntries(players.map((player) => [player.id, null])), ...seats };
    return withMoves(all, planFill(players, groups, all));
  };

  it("joins the own division first, then an empty group, never only the other division", () => {
    const seats = place({ m1: "g1", m2: "g1", w1: "g2", w2: "g2" });
    expect([seats.m3, seats.w3]).toEqual(["g1", "g2"]);
    expect([seats.m4, seats.m5, seats.m6]).toEqual(["g3", "g3", "g3"]);
  });

  it("joins a mixed group before it opens an empty one", () => {
    expect(place({ m1: "g1", w1: "g1" }, field(2, 1)).m2).toBe("g1");
  });

  it("leaves people without a group when nothing is free, and moves nobody else", () => {
    const seats = place({ m1: "g1", m2: "g1", m3: "g1", w1: "g2" }, field(3, 1));
    expect(seats).toEqual({ m1: "g1", m2: "g1", m3: "g1", w1: "g2" });
    expect(planFill(field(2, 0), [], { m1: null, m2: null })).toEqual([]);
    expect(planFill(field(2, 0), [{ capacity: 1, id: "g1", no: 1 }], { m1: null, m2: null })).toHaveLength(1);
  });
});

describe("nextGroupSlot", () => {
  const at = (teeTime: string | null, startHole = 1) => ({ startHole, teeTime });

  it("starts at the event's tee-off time", () => {
    expect(nextGroupSlot([], "06:30")).toEqual(at("06:30"));
    expect(nextGroupSlot([], null)).toEqual(at(null));
  });

  it("goes on with the same minutes", () => {
    expect(nextGroupSlot([at("07:00")], "07:00")).toEqual(at("07:08"));
    expect(nextGroupSlot([at("07:00", 10), at("07:12", 10)], "07:00")).toEqual(at("07:24", 10));
    expect(nextGroupSlot([at("07:00"), at(null)], "07:00")).toEqual(at(null));
  });

  it("takes hole 1 and 10 in turn", () => {
    expect(nextGroupSlot([at("07:00"), at("07:00", 10), at("07:09")], "07:00")).toEqual(at("07:09", 10));
    expect(nextGroupSlot([at("07:00"), at("07:00", 10), at("07:09"), at("07:09", 10)], "07:00")).toEqual(at("07:18"));
  });

  it("takes the next hole of a shotgun start, also after hole 10", () => {
    const shotgun = (count: number) => Array.from({ length: count }, (_, i) => at("12:00", (i % 18) + 1));
    expect(nextGroupSlot(shotgun(10), "12:00")).toEqual(at("12:00", 11));
    expect(nextGroupSlot(shotgun(18), "12:00")).toEqual(at("12:00", 1));
  });
});
