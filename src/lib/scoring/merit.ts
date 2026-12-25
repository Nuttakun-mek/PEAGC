// Order of Merit (อันดับสะสมประจำปี). Pure functions: the season standings are worked out from
// each competition's published result, so changing the points table re-ranks the whole year.
//
// Per event
//   - Only members score; guests are left out and the members are ranked again among themselves
//     (a guest who wins does not take the winner's points).
//   - Position points come from the club's table (1st, 2nd, ...). Players tied on a position share
//     the points of the places they fill (tied 2nd of two = average of 2nd and 3rd).
//   - Position points are multiplied by the event's weight (x2 for a major). Weight 0 = the event
//     does not count at all.
//   - Everyone who handed in a card gets the points for playing, also with no return.
//   - basis "flight": positions inside each flight, each flight with the full table.
// Season
//   - Total of the best N events (0 = every event). Higher total ranks first; a tie goes to the
//     better best finish, then shares the rank.

export type MeritBasis = "overall" | "flight";

export type MeritSettings = {
  basis: MeritBasis;
  /** 0 = every event counts. */
  bestOf: number;
  membersVisible: boolean;
  participationPoints: number;
  /** Points for 1st, 2nd, ... Places past the end get none. */
  points: number[];
};

export const defaultMeritSettings: MeritSettings = {
  basis: "overall",
  bestOf: 0,
  membersVisible: false,
  participationPoints: 1,
  points: [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
};

export const meritWeights = [0, 1, 1.5, 2, 3] as const;

export const meritWeightLabels: Record<string, string> = {
  "0": "ไม่นับ",
  "1": "ปกติ",
  "1.5": "x1.5",
  "2": "x2",
  "3": "x3",
};

export const meritBasisLabels: Record<MeritBasis, string> = {
  flight: "แยกตามไฟลท์ (แต่ละไฟลท์ได้คะแนนตามตารางเต็ม)",
  overall: "อันดับรวมทั้งรายการ",
};

/** One row of a published leaderboard (snapshot overall row). */
export type MeritResultRow = {
  flight: string;
  flightRank: number | null;
  /** null = guest. */
  memberId: string | null;
  rank: number | null;
};

export type MeritEvent = {
  date: string;
  id: string;
  name: string;
  results: MeritResultRow[];
  weight: number;
};

export type MeritEventScore = {
  eventId: string;
  points: number;
  /** Position among members (in the flight for basis "flight"); null = no return. */
  position: number | null;
  /** Inside the best-N that make the total. */
  counted: boolean;
  tied: boolean;
};

export type MeritRow = {
  bestPosition: number | null;
  events: MeritEventScore[];
  memberId: string;
  played: number;
  rank: number;
  tied: boolean;
  total: number;
};

const round1 = (value: number) => Math.round(value * 10) / 10;

/** "25, 20 16" -> [25, 20, 16]. Error text in Thai when it cannot be used. */
export function parsePointsTable(text: string): { error: string | null; points: number[] } {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return { error: "ใส่คะแนนอย่างน้อยอันดับ 1", points: [] };
  if (parts.length > 50) return { error: "ใส่ได้ไม่เกิน 50 อันดับ", points: [] };
  const points = parts.map(Number);
  if (points.some((value) => !Number.isInteger(value) || value < 0 || value > 1000)) {
    return { error: "คะแนนแต่ละอันดับเป็นจำนวนเต็ม 0-1000", points: [] };
  }
  if (points.some((value, i) => i > 0 && value > points[i - 1])) {
    return { error: "คะแนนอันดับหลังต้องไม่มากกว่าอันดับก่อนหน้า", points: [] };
  }
  return { error: null, points };
}

/** 18 -> "18", 17.5 -> "17.5". */
export function formatMeritPoints(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Positions among members, with ties sharing a position: rank 1,1,3 stay 1,1,3 after guests leave. */
function memberPositions(rows: { memberId: string; rank: number | null }[]) {
  const ranked = rows.filter((row) => row.rank !== null).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const result = new Map<string, { position: number | null; tiedWith: number }>();
  for (const row of ranked) {
    const position = 1 + ranked.filter((other) => (other.rank ?? 0) < (row.rank ?? 0)).length;
    const tiedWith = ranked.filter((other) => other.rank === row.rank).length;
    result.set(row.memberId, { position, tiedWith });
  }
  for (const row of rows) if (row.rank === null) result.set(row.memberId, { position: null, tiedWith: 1 });
  return result;
}

/** Points per member for one event (members who played only). */
export function eventMeritScores(settings: MeritSettings, event: MeritEvent): Map<string, Omit<MeritEventScore, "counted">> {
  const scores = new Map<string, Omit<MeritEventScore, "counted">>();
  if (event.weight <= 0) return scores;
  const members = new Map<string, MeritResultRow>();
  for (const row of event.results) if (row.memberId && !members.has(row.memberId)) members.set(row.memberId, row);

  const groups = new Map<string, { memberId: string; rank: number | null }[]>();
  for (const [memberId, row] of members) {
    const key = settings.basis === "flight" ? row.flight || "" : "";
    const rank = settings.basis === "flight" && row.flight ? row.flightRank : row.rank;
    groups.set(key, [...(groups.get(key) ?? []), { memberId, rank }]);
  }

  for (const rows of groups.values()) {
    for (const [memberId, { position, tiedWith }] of memberPositions(rows)) {
      let placePoints = 0;
      if (position !== null) {
        let sum = 0;
        for (let place = position; place < position + tiedWith; place += 1) sum += settings.points[place - 1] ?? 0;
        placePoints = sum / tiedWith;
      }
      scores.set(memberId, {
        eventId: event.id,
        points: round1(placePoints * event.weight + settings.participationPoints),
        position,
        tied: position !== null && tiedWith > 1,
      });
    }
  }
  return scores;
}

/** Season standings, best first. Members who played no counted event are left out. */
export function computeOrderOfMerit(settings: MeritSettings, events: MeritEvent[]): MeritRow[] {
  const ordered = [...events].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const byMember = new Map<string, Omit<MeritEventScore, "counted">[]>();
  for (const event of ordered) {
    for (const [memberId, score] of eventMeritScores(settings, event)) {
      byMember.set(memberId, [...(byMember.get(memberId) ?? []), score]);
    }
  }

  const rows = [...byMember.entries()].map(([memberId, scores]) => {
    const best = [...scores].sort((a, b) => b.points - a.points || a.eventId.localeCompare(b.eventId));
    const countedIds = new Set((settings.bestOf > 0 ? best.slice(0, settings.bestOf) : best).map((score) => score.eventId));
    const eventsOut = scores.map((score) => ({ ...score, counted: countedIds.has(score.eventId) }));
    const positions = scores.map((score) => score.position).filter((value): value is number => value !== null);
    return {
      bestPosition: positions.length ? Math.min(...positions) : null,
      events: eventsOut,
      memberId,
      played: scores.length,
      total: round1(eventsOut.filter((score) => score.counted).reduce((sum, score) => sum + score.points, 0)),
    };
  });

  const better = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    b.total - a.total || (a.bestPosition ?? Infinity) - (b.bestPosition ?? Infinity);
  rows.sort((a, b) => better(a, b) || a.memberId.localeCompare(b.memberId));

  return rows.map((row) => {
    const rank = 1 + rows.filter((other) => better(other, row) < 0).length;
    const tied = rows.some((other) => other !== row && better(other, row) === 0);
    return { ...row, rank, tied };
  });
}

/** Buddhist-era year for display: 2026 -> 2569. */
export function thaiYear(year: number) {
  return year + 543;
}
