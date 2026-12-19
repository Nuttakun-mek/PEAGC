/**
 * Server clock for the countdown. Phones are often seconds off; the opening moment must follow
 * the server, so the page measures `offset = server − device` against /api/half-half-69/now and
 * shows `Date.now() + offset`. The database still makes the real decision when a booking arrives.
 */

export type Hh69ClockSample = { offset: number; rtt: number };

/** One round trip: the server read its clock about halfway between sending and receiving. */
export function hh69ClockOffset(serverNowMs: number, sentAtMs: number, receivedAtMs: number): number {
  return Math.round(serverNowMs - (sentAtMs + receivedAtMs) / 2);
}

/** The sample with the shortest round trip has the smallest possible error (± rtt/2). */
export function hh69BestOffset(samples: readonly Hh69ClockSample[]): number | null {
  let best: Hh69ClockSample | null = null;
  for (const sample of samples) {
    if (!Number.isFinite(sample.offset) || !Number.isFinite(sample.rtt) || sample.rtt < 0) continue;
    if (!best || sample.rtt < best.rtt) best = sample;
  }
  return best ? best.offset : null;
}

/** Milliseconds from `nowMs` until an ISO instant (negative once it has passed; null when unset). */
export function hh69MsUntil(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at - nowMs;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * "hh:mm:ss" (with "n วัน " in front past 24 hours). Seconds round up, so the display reads
 * 00:00:01 during the last second and the page opens exactly when it reaches 00:00:00.
 */
export function hh69FormatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "00:00:00";
  const total = Math.ceil(ms / 1000);
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${days ? `${days} วัน ` : ""}${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
