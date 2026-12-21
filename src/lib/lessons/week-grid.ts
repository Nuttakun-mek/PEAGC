// Time grid of the admin week view: which hours to show, and where each round sits in its day
// column (minutes from the top, and a lane when rounds overlap). Pure; tested in week-grid.test.ts.
import { hh69ClockMinutes } from "../hh69/when";

type Timed = { end_time: string; start_time: string };

/** Hours always shown, so empty evenings can be tapped. */
const FIRST_HOUR = 8;
const LAST_HOUR = 20;

const minutesOf = (time: string) => hh69ClockMinutes(time) ?? 0;

/** [first, last) hours of the grid: 8:00–20:00, wider when a round starts earlier or ends later. */
export function gridHours(slots: readonly Timed[]) {
  const starts = slots.map((slot) => Math.floor(minutesOf(slot.start_time) / 60));
  const ends = slots.map((slot) => Math.ceil(minutesOf(slot.end_time) / 60));
  const from = Math.min(FIRST_HOUR, ...starts);
  const to = Math.max(LAST_HOUR, ...ends);
  return { from, hours: Array.from({ length: to - from }, (_, index) => from + index), to };
}

/** Heights in rem: an hour with a round has room for the time, two names and the instructor. */
const BUSY_HOUR = 5;
const QUIET_HOUR = 1.75;
const EMPTY_WEEK_HOUR = 3;

/**
 * Hours of the week with no round on any day are drawn low, so the hours that have one get the
 * room. `at(minutes)` is how far down (rem) a moment sits, counted from the top of the grid.
 */
export function gridScale(slots: readonly Timed[], fromHour: number, hours: readonly number[]) {
  const busy = new Set<number>();
  for (const slot of slots) {
    const start = minutesOf(slot.start_time);
    const end = Math.max(start + 15, minutesOf(slot.end_time));
    for (let hour = Math.floor(start / 60); hour * 60 < end; hour += 1) busy.add(hour);
  }
  const heights = hours.map((hour) => (busy.has(hour) ? BUSY_HOUR : busy.size ? QUIET_HOUR : EMPTY_WEEK_HOUR));
  const at = (minutes: number) =>
    heights.reduce((sum, height, index) => sum + height * Math.min(1, Math.max(0, (minutes - index * 60) / 60)), 0);
  return { at, height: (hour: number) => heights[hour - fromHour] };
}

export type PlacedSlot<T> = { lane: number; lanes: number; minutes: number; slot: T; top: number };

/** Places one day's rounds: overlapping rounds share the column side by side. */
export function placeDay<T extends Timed>(slots: readonly T[], fromHour: number): PlacedSlot<T>[] {
  const sorted = [...slots].sort((a, b) => a.start_time.localeCompare(b.start_time) || b.end_time.localeCompare(a.end_time));
  const placed: PlacedSlot<T>[] = [];
  let cluster: PlacedSlot<T>[] = [];
  let laneEnds: number[] = [];
  const close = () => {
    cluster.forEach((item) => (item.lanes = laneEnds.length));
    cluster = [];
    laneEnds = [];
  };
  for (const slot of sorted) {
    const start = minutesOf(slot.start_time);
    const end = Math.max(start + 15, minutesOf(slot.end_time));
    if (laneEnds.length && laneEnds.every((laneEnd) => laneEnd <= start)) close();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    const item = { lane, lanes: 1, minutes: end - start, slot, top: start - fromHour * 60 };
    cluster.push(item);
    placed.push(item);
  }
  close();
  return placed;
}
