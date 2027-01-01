import { type FlightMode, type FlightRange, evenSizes, splitIntoFlights } from "./flights";
import { type AssignStrategy, type GroupPlanItem, MAX_PAIRING_GROUPS, addMinutes, autoAssignPlayers, planPairingGroups } from "./pairing";
import { type BoardGroup, type BoardPlayer, type SeatMove, type Seats, divisionMix } from "./pairing-board";

// "จัดให้อัตโนมัติ". Pure, so the panel can say how many groups a choice makes before anything is
// written; the action then makes exactly those.

export type DrawPlayer = Pick<BoardPlayer, "createdAt" | "division" | "handicap" | "id">;

export type DrawSettings = {
  firstTeeTime: string;
  /** Flights by handicap: "single" = none, thirds = A/B/C, ranges = those of the competition's rules. */
  flights: FlightMode;
  /** Only for "empty": how many groups. */
  groupCount: number;
  groupSize: number;
  intervalMinutes: number;
  /** คละฝีมือ, ฝีมือใกล้กัน, ตามลำดับสมัคร, or empty groups with their times that staff fill by hand. */
  mix: AssignStrategy | "empty";
  separateDivisions: boolean;
  /** One hole, hole 1 and 10 together, or every group on its own hole at the same time. */
  start: "one_tee" | "shotgun" | "two_tees";
};

export type DrawnGroup = GroupPlanItem & { flight: string | null; playerIds: string[] };

/** Why a draw cannot be made: said by the panel before the press, and by the page after it. */
export const drawProblems: Record<string, string> = {
  "invalid-group-count": "ใส่จำนวนก๊วน 1-60 ก๊วน",
  "invalid-group-size": "จำนวนคนต่อก๊วนต้องอยู่ระหว่าง 1-8 คน",
  "invalid-interval": "ใส่ระยะห่างระหว่างก๊วน 1-60 นาที",
  "invalid-tee-time": "เลือกเวลาของก๊วนแรกก่อน",
  "no-flight-ranges": "กติกายังไม่มีช่วงไฟลท์ ตั้งในหน้าสกอร์ก่อน หรือเลือกแบ่งแบบอื่น",
  "no-players": "ยังไม่มีผู้เล่นให้จัด",
  "too-many-groups": "จัดได้ไม่เกิน 60 ก๊วน (Shotgun ไม่เกิน 36 ก๊วน) เพิ่มจำนวนคนต่อก๊วน",
};

/** Groups of nearly the same size (9 players in fours: 3/3/3, not 4/4/1). */
function mixIntoGroups(players: DrawPlayer[], groupSize: number, mix: AssignStrategy) {
  const groups = evenSizes(players.length, Math.ceil(players.length / groupSize)).map((capacity, index) => ({ capacity, groupNo: index + 1, id: String(index), occupied: 0 }));
  const { assignments } = autoAssignPlayers(players, groups, mix);
  return groups.map((group) => assignments.filter((item) => item.groupId === group.id).map((item) => item.registrationId));
}

type DrawEvent = { divisions: string[]; ranges: FlightRange[] };

/** Divisions first, flights inside them, then groups. */
function splitPlayers(players: DrawPlayer[], { flights, groupSize, separateDivisions }: DrawSettings, mix: AssignStrategy, event: DrawEvent) {
  const pools = separateDivisions ? divisionMix(players, event.divisions).map(({ name }) => players.filter((player) => player.division === name)) : [players];
  const byId = new Map(players.map((player) => [player.id, player]));
  return pools.flatMap((pool) =>
    splitIntoFlights(pool, { mode: flights, ranges: event.ranges }).flatMap((flight) => {
      const members = flight.players.map((player) => byId.get(player.id)!);
      return mixIntoGroups(members, groupSize, mix).map((playerIds) => ({ flight: flight.name || null, playerIds }));
    }),
  );
}

/** The whole draw: who plays together, and when and where each group starts. */
export function planDraw(players: DrawPlayer[], settings: DrawSettings, event: DrawEvent): { error: string } | { groups: DrawnGroup[] } {
  const { groupCount, groupSize, mix, start } = settings;
  if (!(groupSize >= 1 && groupSize <= 8)) return { error: "invalid-group-size" };
  if (mix === "empty" && !(groupCount >= 1)) return { error: "invalid-group-count" };
  if (mix !== "empty" && settings.flights === "ranges" && !event.ranges.length) return { error: "no-flight-ranges" };

  const drawn =
    mix === "empty"
      ? Array.from({ length: Math.min(groupCount, MAX_PAIRING_GROUPS + 1) }, () => ({ flight: null, playerIds: [] }))
      : splitPlayers(players, settings, mix, event);
  const times = planPairingGroups({
    firstTeeTime: settings.firstTeeTime,
    groupSize,
    intervalMinutes: settings.intervalMinutes,
    mode: start === "shotgun" ? "shotgun" : "tee_times",
    playerCount: drawn.length * groupSize,
    splitTee: start === "two_tees",
  });
  return "error" in times ? times : { groups: drawn.map((group, index) => ({ ...times.items[index], ...group })) };
}

/** "4 คน 3 ก๊วน · 3 คน 2 ก๊วน" */
export function groupSizesText(sizes: number[]) {
  return [...new Set(sizes)]
    .sort((a, b) => b - a)
    .map((size) => `${size} คน ${sizes.filter((item) => item === size).length} ก๊วน`)
    .join(" · ");
}

/**
 * "เติมลงที่ว่าง": people without a group take the free places, nobody else moves. They join their
 * own division, then a group that is mixed already, then an empty one; never a group of only the
 * other division. The smallest of those groups comes first.
 */
export function planFill(players: DrawPlayer[], groups: Pick<BoardGroup, "capacity" | "id" | "no">[], seats: Seats): SeatMove[] {
  const inGroup = new Map(groups.map((group) => [group.id, players.filter((player) => seats[player.id] === group.id).map((player) => player.division)]));
  const rank = (divisions: string[], own: string) => (!divisions.length ? 2 : new Set(divisions).size > 1 ? 1 : divisions[0] === own ? 0 : 3);
  const moves: SeatMove[] = [];
  for (const player of players.filter((item) => seats[item.id] === null).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const [best] = groups
      .map((group) => ({ divisions: inGroup.get(group.id)!, group }))
      .filter(({ divisions, group }) => divisions.length < group.capacity && rank(divisions, player.division) < 3)
      .sort((a, b) => rank(a.divisions, player.division) - rank(b.divisions, player.division) || a.divisions.length - b.divisions.length || a.group.no - b.group.no);
    if (!best) continue;
    best.divisions.push(player.division);
    moves.push({ from: null, playerId: player.id, to: best.group.id });
  }
  return moves;
}

type Slot = Pick<BoardGroup, "startHole" | "teeTime">;

/** Where "เพิ่มก๊วน" puts the next group: it goes on the way the last ones do. */
export function nextGroupSlot(groups: Slot[], teeOffTime: string | null): Slot {
  const [previous, last] = [groups.at(-2), groups.at(-1)];
  if (!last) return { startHole: 1, teeTime: teeOffTime };
  const holes = new Set(groups.map((group) => group.startHole));
  const twoTees = holes.size === 2 && holes.has(1) && holes.has(10);
  if (twoTees && last.startHole === 1) return { startHole: 10, teeTime: last.teeTime };
  if (!twoTees && previous?.teeTime === last.teeTime && previous?.startHole !== last.startHole) {
    return { startHole: (last.startHole % 18) + 1, teeTime: last.teeTime };
  }
  const gap = minutesOf(last.teeTime) - minutesOf(groups.findLast((group) => group.teeTime !== last.teeTime)?.teeTime);
  return { startHole: twoTees ? 1 : last.startHole, teeTime: last.teeTime && addMinutes(last.teeTime, gap >= 1 && gap <= 60 ? gap : 8) };
}

function minutesOf(time: string | null | undefined) {
  return time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : Number.NaN;
}
