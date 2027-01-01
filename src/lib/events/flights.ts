// Flights by handicap for the pairing draw. Players are sorted by handicap (lowest first, no
// handicap last) and split into thirds (A/B/C) or the handicap ranges of the competition's rules.

export type FlightPlayer = { createdAt?: string; handicap: number | null; id: string };
export type FlightRange = { maxHandicap: number; minHandicap: number; name: string };

export type FlightMode = "thirds" | "ranges" | "single";

export const NO_HANDICAP_FLIGHT = "ไม่มีแต้มต่อ";
export const OUTSIDE_FLIGHT = "นอกไฟลท์";

function byHandicap(a: FlightPlayer, b: FlightPlayer) {
  const ah = a.handicap ?? Number.POSITIVE_INFINITY;
  const bh = b.handicap ?? Number.POSITIVE_INFINITY;
  if (ah !== bh) return ah - bh;
  return (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id);
}

/** Split `n` into `parts` sizes that differ by at most one, larger first. */
export function evenSizes(n: number, parts: number) {
  if (parts <= 0 || n <= 0) return [];
  const base = Math.floor(n / parts);
  const extra = n % parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

export function splitIntoFlights(players: FlightPlayer[], options: { mode: FlightMode; ranges?: FlightRange[] }): { name: string; players: FlightPlayer[] }[] {
  const sorted = [...players].sort(byHandicap);
  if (options.mode === "single" || !sorted.length) return sorted.length ? [{ name: "", players: sorted }] : [];

  if (options.mode === "ranges") {
    const ranges = [...(options.ranges ?? [])].sort((a, b) => a.minHandicap - b.minHandicap);
    const buckets = new Map<string, FlightPlayer[]>();
    for (const player of sorted) {
      const name =
        player.handicap === null
          ? NO_HANDICAP_FLIGHT
          : (ranges.find((range) => player.handicap! >= range.minHandicap && player.handicap! <= range.maxHandicap)?.name ?? OUTSIDE_FLIGHT);
      buckets.set(name, [...(buckets.get(name) ?? []), player]);
    }
    return [...ranges.map((range) => range.name), NO_HANDICAP_FLIGHT, OUTSIDE_FLIGHT]
      .filter((name) => buckets.get(name)?.length)
      .map((name) => ({ name, players: buckets.get(name)! }));
  }

  let cursor = 0;
  return evenSizes(sorted.length, Math.min(3, sorted.length)).map((size, i) => ({
    name: ["A", "B", "C"][i],
    players: sorted.slice(cursor, (cursor += size)),
  }));
}
