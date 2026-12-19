"use client";

import { useEffect, useState } from "react";

import { type Hh69ClockSample, hh69BestOffset, hh69ClockOffset } from "@/lib/hh69/clock";
import { HH69_API_PATH } from "@/lib/hh69/types";

async function measure(): Promise<Hh69ClockSample | null> {
  const sentAt = Date.now();
  const response = await fetch(`${HH69_API_PATH}/now`, { cache: "no-store", headers: { accept: "application/json" } });
  const receivedAt = Date.now();
  if (!response.ok) return null;
  const body = (await response.json()) as { now?: unknown };
  return typeof body.now === "number" ? { offset: hh69ClockOffset(body.now, sentAt, receivedAt), rtt: receivedAt - sentAt } : null;
}

/**
 * `server − device` in milliseconds. Three quick samples against /api/half-half-69/now, keeping
 * the shortest round trip; measured again when the phone comes back to the page (the device
 * clock may have been changed, or the tab slept). 0 until the first answer.
 */
export function useHh69ClockOffset() {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    let stopped = false;
    let running = false;

    const sync = async () => {
      if (running) return;
      running = true;
      const samples: Hh69ClockSample[] = [];
      for (let attempt = 0; attempt < 3 && !stopped; attempt += 1) {
        try {
          const sample = await measure();
          if (sample) samples.push(sample);
        } catch {
          break;
        }
      }
      running = false;
      const best = hh69BestOffset(samples);
      if (!stopped && best !== null) setOffset(best);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void sync();
    };
    const first = window.setTimeout(() => void sync(), 0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return offset;
}

/**
 * Server time (ms), ticking on whole seconds. Starts at `initialMs` (the server's time at render)
 * so the server HTML and the first client render agree.
 */
export function useHh69Now(offsetMs: number, initialMs: number) {
  const [now, setNow] = useState(initialMs);

  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const current = Date.now() + offsetMs;
      setNow(current);
      timer = window.setTimeout(tick, 1000 - (((current % 1000) + 1000) % 1000) + 5);
    };
    timer = window.setTimeout(tick, 0);
    return () => window.clearTimeout(timer);
  }, [offsetMs]);

  return now;
}
