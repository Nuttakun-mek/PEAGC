// The group board ("จัดก๊วนแบบลากวาง"): what a drag or a tap means, whether it fits, and in which
// order it is written. Pure: the screen shows a move at once with it, the server checks it again.

export type BoardGroup = {
  capacity: number;
  flight: string | null;
  /** The group keeps its own score through a link (QR); deleting the group ends that link. */
  hasScoreLink: boolean;
  id: string;
  no: number;
  note: string | null;
  startHole: number;
  /** "07:08"; null = no time yet. */
  teeTime: string | null;
};

export type BoardPlayer = {
  checkedIn: boolean;
  createdAt: string;
  /** "" when the event has no divisions or the player has none. */
  division: string;
  groupId: string | null;
  handicap: number | null;
  id: string;
  /** Has a member record, so publishing the draw notifies them. */
  isMember: boolean;
  name: string;
  /** Name of the tee when it is not the event's own tee. */
  tee: string | null;
  /** "ค้างชำระ" or "รอตรวจสลิป"; null once the fee is settled, or when there is none. */
  unpaid: string | null;
};

/** player id -> group id, null = "ยังไม่มีก๊วน". Somebody who is not a key is not in the field. */
export type Seats = Record<string, string | null>;

/** `from` is where the person who moves them saw them; the server compares it with where they are. */
export type SeatMove = { from: string | null; playerId: string; to: string | null };

type Places = Pick<BoardGroup, "capacity" | "id" | "no">;

export function seatsOf(players: Pick<BoardPlayer, "groupId" | "id">[]): Seats {
  return Object.fromEntries(players.map((player) => [player.id, player.groupId]));
}

export function withMoves(seats: Seats, moves: SeatMove[]): Seats {
  return { ...seats, ...Object.fromEntries(moves.map((move) => [move.playerId, move.to])) };
}

/** Players per group id. */
export function countSeats(seats: Seats) {
  const counts = new Map<string, number>();
  for (const groupId of Object.values(seats)) {
    if (groupId) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return counts;
}

/** Puts a player in a group, or back without one (`to` null). "full": there is no free place. */
export function movePlayer(groups: Places[], seats: Seats, playerId: string, to: string | null): SeatMove[] | "full" {
  const from = seats[playerId];
  if (from === to) return [];
  const group = groups.find((item) => item.id === to);
  if (group && (countSeats(seats).get(group.id) ?? 0) >= group.capacity) return "full";
  return [{ from, playerId, to }];
}

/** Two players change places, also with somebody who has no group: the other one then has none. */
export function swapPlayers(seats: Seats, playerId: string, otherId: string): SeatMove[] {
  const [from, to] = [seats[playerId], seats[otherId]];
  if (from === to) return [];
  return [
    { from, playerId, to },
    { from: to, playerId: otherId, to: from },
  ];
}

export function undoMoves(moves: SeatMove[]): SeatMove[] {
  return moves.map(({ from, playerId, to }) => ({ from: to, playerId, to: from }));
}

export type MoveProblem =
  /** Somebody else moved this player; `groupNo` is where they are now (null = no group). */
  | { groupNo: number | null; playerId: string; status: "moved" }
  | { groupNo: number; status: "full" }
  /** The player left the field, or the group was deleted. */
  | { status: "gone" };

export type MoveAnswer = MoveProblem | { status: "failed" | "forbidden" | "saved" | "signed-out" };

/** Compares moves with the board as it is now. Null = they can be written. */
export function checkMoves(groups: Places[], seats: Seats, moves: SeatMove[]): MoveProblem | null {
  const byId = new Map(groups.map((group) => [group.id, group]));
  for (const { from, playerId, to } of moves) {
    if (!Object.hasOwn(seats, playerId) || (to !== null && !byId.has(to))) return { status: "gone" };
    if (seats[playerId] !== from) return { groupNo: byId.get(seats[playerId] ?? "")?.no ?? null, playerId, status: "moved" };
  }
  const counts = countSeats(withMoves(seats, moves));
  const targets = new Set(moves.map((move) => move.to));
  const full = groups.find((group) => targets.has(group.id) && (counts.get(group.id) ?? 0) > group.capacity);
  return full ? { groupNo: full.no, status: "full" } : null;
}

/**
 * The order in which moves are written. The database checks the places of a group on every single
 * write, so two players of full groups cannot simply change places: `release` is written first and
 * takes out who has to make room (and who ends up without a group). Everybody else goes straight
 * from one group to the other. After that `fill` can be written in any order.
 */
export function planSeatWrites(groups: Places[], seats: Seats, moves: SeatMove[]) {
  const counts = countSeats(seats);
  const joining = new Map<string, string[]>();
  for (const { playerId, to } of moves) {
    if (to) joining.set(to, [...(joining.get(to) ?? []), playerId]);
  }
  const crowded = new Set(groups.filter((group) => (counts.get(group.id) ?? 0) + (joining.get(group.id)?.length ?? 0) > group.capacity).map((group) => group.id));
  return {
    fill: [...joining].map(([groupId, playerIds]) => ({ groupId, playerIds })),
    release: moves.filter(({ from, to }) => from !== null && (to === null || crowded.has(from))).map((move) => move.playerId),
  };
}

// ---------- what a group card says ----------

/** Players per division in the event's own order; "" (no division) last. */
export function divisionMix(players: Pick<BoardPlayer, "division">[], order: string[]) {
  const names = [...new Set([...order, ...players.map((player) => player.division).filter(Boolean), ""])];
  return names.map((name) => ({ count: players.filter((player) => player.division === name).length, name })).filter((item) => item.count);
}

/** Average of the known handicaps, null when nobody has one. */
export function averageHandicap(players: Pick<BoardPlayer, "handicap">[]) {
  const known = players.flatMap((player) => (player.handicap === null ? [] : [player.handicap]));
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}

/** Every word typed is somewhere in the name. */
export function matchesPlayer(name: string, query: string) {
  const text = name.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
