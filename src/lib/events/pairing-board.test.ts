import { describe, expect, it } from "vitest";

import {
  type SeatMove,
  type Seats,
  averageHandicap,
  checkMoves,
  divisionMix,
  matchesPlayer,
  movePlayer,
  planSeatWrites,
  seatsOf,
  swapPlayers,
  undoMoves,
  withMoves,
} from "./pairing-board";

type Places = { capacity: number; id: string; no: number };

const groups: Places[] = [
  { capacity: 2, id: "g1", no: 1 },
  { capacity: 2, id: "g2", no: 2 },
  { capacity: 3, id: "g3", no: 3 },
];
/** g1 is full (a, b), g2 has one free place (c), g3 is empty, d and e have no group. */
const seats: Seats = { a: "g1", b: "g1", c: "g2", d: null, e: null };

describe("moving a player", () => {
  it("into a free place, to another group, and out of a group", () => {
    expect(movePlayer(groups, seats, "d", "g2")).toEqual([{ from: null, playerId: "d", to: "g2" }]);
    expect(movePlayer(groups, seats, "a", "g3")).toEqual([{ from: "g1", playerId: "a", to: "g3" }]);
    expect(movePlayer(groups, seats, "a", null)).toEqual([{ from: "g1", playerId: "a", to: null }]);
  });

  it("a full group has no place, the own group is no move", () => {
    expect(movePlayer(groups, seats, "d", "g1")).toBe("full");
    expect(movePlayer(groups, seats, "a", "g1")).toEqual([]);
    expect(movePlayer(groups, seats, "d", null)).toEqual([]);
  });

  it("changes the places on the screen", () => {
    expect(withMoves(seats, movePlayer(groups, seats, "a", "g3") as SeatMove[])).toEqual({ ...seats, a: "g3" });
    expect(seatsOf([{ groupId: "g1", id: "a" }, { groupId: null, id: "d" }])).toEqual({ a: "g1", d: null });
  });
});

describe("swapping two players", () => {
  it("works between full groups and with somebody who has no group", () => {
    expect(withMoves(seats, swapPlayers(seats, "a", "c"))).toEqual({ ...seats, a: "g2", c: "g1" });
    expect(withMoves(seats, swapPlayers(seats, "d", "a"))).toEqual({ ...seats, a: null, d: "g1" });
  });

  it("two people of one group, or both without one, change nothing", () => {
    expect(swapPlayers(seats, "a", "b")).toEqual([]);
    expect(swapPlayers(seats, "d", "e")).toEqual([]);
  });

  it("can be undone", () => {
    const moves = swapPlayers(seats, "a", "c");
    expect(withMoves(withMoves(seats, moves), undoMoves(moves))).toEqual(seats);
  });
});

describe("checkMoves: the board may have changed since it was seen", () => {
  it("accepts moves that still fit", () => {
    expect(checkMoves(groups, seats, swapPlayers(seats, "a", "c"))).toBeNull();
    expect(checkMoves(groups, seats, [{ from: null, playerId: "d", to: "g2" }])).toBeNull();
  });

  it("says where somebody else put the player", () => {
    const move = [{ from: "g1", playerId: "a", to: "g2" }];
    expect(checkMoves(groups, { ...seats, a: "g3" }, move)).toEqual({ groupNo: 3, playerId: "a", status: "moved" });
    expect(checkMoves(groups, { ...seats, a: null }, move)).toEqual({ groupNo: null, playerId: "a", status: "moved" });
  });

  it("refuses when the last place was taken meanwhile", () => {
    const move = [{ from: null, playerId: "d", to: "g2" }];
    expect(checkMoves(groups, { ...seats, e: "g2" }, move)).toEqual({ groupNo: 2, status: "full" });
    // Taking somebody out is always possible, also from a group that is too full.
    expect(checkMoves([{ capacity: 1, id: "g1", no: 1 }], { a: "g1", b: "g1" }, [{ from: "g1", playerId: "a", to: null }])).toBeNull();
  });

  it("refuses players who left the field and groups that were deleted", () => {
    expect(checkMoves(groups, seats, [{ from: null, playerId: "x", to: "g3" }])).toEqual({ status: "gone" });
    expect(checkMoves(groups, seats, [{ from: null, playerId: "constructor", to: "g3" }])).toEqual({ status: "gone" });
    expect(checkMoves(groups, seats, [{ from: null, playerId: "d", to: "g9" }])).toEqual({ status: "gone" });
  });
});

/** Writes the way the database does: whoever joins a group is checked against the places left then. */
function write(places: Places[], start: Seats, plan: ReturnType<typeof planSeatWrites>) {
  const now = { ...start };
  for (const playerId of plan.release) now[playerId] = null;
  for (const { groupId, playerIds } of plan.fill) {
    for (const playerId of playerIds) {
      const others = Object.entries(now).filter(([id, at]) => at === groupId && id !== playerId).length;
      if (others >= places.find((group) => group.id === groupId)!.capacity) throw new Error("PAIRING_GROUP_FULL");
      now[playerId] = groupId;
    }
  }
  return now;
}

describe("planSeatWrites", () => {
  it("empties full groups first when two players change places", () => {
    const places = [{ capacity: 1, id: "g1", no: 1 }, { capacity: 1, id: "g2", no: 2 }];
    const start = { a: "g1", b: "g2" };
    const plan = planSeatWrites(places, start, swapPlayers(start, "a", "b"));
    expect(plan.release).toEqual(["a", "b"]);
    expect(write(places, start, plan)).toEqual({ a: "g2", b: "g1" });
    // Straight from group to group the database refuses the first of the two.
    expect(() => write(places, start, { ...plan, release: [] })).toThrow("PAIRING_GROUP_FULL");
  });

  it("goes straight into a free place, without a moment outside a group", () => {
    expect(planSeatWrites(groups, seats, [{ from: "g1", playerId: "a", to: "g3" }])).toEqual({ fill: [{ groupId: "g3", playerIds: ["a"] }], release: [] });
  });

  it("reaches any board from any other, whatever group is written first", () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const seatAll = (places: Places[], ids: string[]): Seats => {
      const left = new Map(places.map((group) => [group.id, group.capacity]));
      return Object.fromEntries(
        ids.map((id) => {
          const group = random(6) ? places[random(places.length)] : null;
          if (!group || !left.get(group.id)) return [id, null];
          left.set(group.id, left.get(group.id)! - 1);
          return [id, group.id];
        }),
      );
    };
    for (let round = 0; round < 300; round += 1) {
      const places = Array.from({ length: 1 + random(8) }, (_, i) => ({ capacity: 1 + random(4), id: `g${i}`, no: i + 1 }));
      const ids = Array.from({ length: 1 + random(28) }, (_, i) => `p${i}`);
      const start = seatAll(places, ids);
      const wanted = seatAll(places, ids);
      const moves = ids.filter((id) => start[id] !== wanted[id]).map((id) => ({ from: start[id], playerId: id, to: wanted[id] }));
      expect(checkMoves(places, start, moves)).toBeNull();
      const plan = planSeatWrites(places, start, moves);
      expect(write(places, start, plan)).toEqual(wanted);
      expect(write(places, start, { ...plan, fill: [...plan.fill].reverse() })).toEqual(wanted);
    }
  });
});

describe("a group card", () => {
  it("counts divisions in the event's order, no division last", () => {
    const players = ["หญิง", "ชาย", "", "ชาย", "อาวุโส"].map((division) => ({ division }));
    expect(divisionMix(players, ["ชาย", "หญิง", "เยาวชน"])).toEqual([
      { count: 2, name: "ชาย" },
      { count: 1, name: "หญิง" },
      { count: 1, name: "อาวุโส" },
      { count: 1, name: "" },
    ]);
  });

  it("averages the handicaps that are known", () => {
    expect(averageHandicap([{ handicap: 10 }, { handicap: null }, { handicap: 15 }])).toBe(12.5);
    expect(averageHandicap([{ handicap: null }])).toBeNull();
  });

  it("finds a player by parts of the name", () => {
    expect(["สมชาย", "ใจดี สมชาย", "ชาย"].every((query) => matchesPlayer("สมชาย ใจดี (ชาย)", query))).toBe(true);
    expect(["สมหญิง", "สมชาย ทองดี"].some((query) => matchesPlayer("สมชาย ใจดี (ชาย)", query))).toBe(false);
  });
});
