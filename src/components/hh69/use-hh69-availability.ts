"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { HH69_POLL_JITTER_MS, HH69_POLL_MS, hh69DiffAvailability, type Hh69PublicCohort } from "@/lib/hh69/public";
import { hh69PublicSampleAvailability } from "@/lib/hh69/sample";
import { HH69_API_PATH, type Hh69Availability } from "@/lib/hh69/types";

type Options = {
  /** Called with every newer snapshot (after the state update is queued). */
  onUpdate?: (prev: Hh69Availability, next: Hh69Availability) => void;
  /** Bypass preview: simulate snapshots locally instead of calling the API. */
  previewCohort?: Hh69PublicCohort | null;
};

/**
 * Seat counts of one cohort, kept fresh by polling /api/half-half-69/availability every 3 s plus
 * 0–500 ms of jitter. Polling pauses while the tab is hidden and reloads at once when it returns
 * (or when the network comes back). `offline` turns on after a failed poll and off after the next
 * good one. Snapshots older than the one on screen (another CDN copy) are ignored.
 */
export function useHh69Availability(cohortId: string, initial: Hh69Availability, options: Options = {}) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const [gone, setGone] = useState(false);
  /** Per round: how many times it changed. Used as a React key to replay the gold flash. */
  const [flash, setFlash] = useState<Record<string, number>>({});
  const latest = useRef(initial);
  const reloadRef = useRef<() => void>(() => undefined);
  const previewCohort = options.previewCohort ?? null;

  const notify = useEffectEvent((prev: Hh69Availability, next: Hh69Availability) => {
    options.onUpdate?.(prev, next);
  });

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let controller: AbortController | null = null;
    let previewTick = 0;
    const url = `${HH69_API_PATH}/availability?cohort=${encodeURIComponent(cohortId)}`;

    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      if (!stopped) timer = window.setTimeout(load, delay);
    };
    const nextDelay = () => HH69_POLL_MS + Math.random() * HH69_POLL_JITTER_MS;

    const apply = (next: Hh69Availability) => {
      const prev = latest.current;
      if (Date.parse(next.server_now) < Date.parse(prev.server_now)) return;
      latest.current = next;
      const { changed } = hh69DiffAvailability(prev, next, []);
      if (changed.length) {
        setFlash((current) => {
          const copy = { ...current };
          for (const id of changed) copy[id] = (copy[id] ?? 0) + 1;
          return copy;
        });
      }
      setData(next);
      notify(prev, next);
    };

    async function load() {
      if (stopped || document.visibilityState === "hidden") return; // resumes on visibilitychange
      controller?.abort();
      const own = new AbortController();
      controller = own;
      try {
        let next: Hh69Availability;
        if (previewCohort) {
          previewTick += 1;
          next = hh69PublicSampleAvailability(previewCohort, Date.now(), previewTick);
        } else {
          const response = await fetch(url, { headers: { accept: "application/json" }, signal: own.signal });
          if (response.status === 404) {
            // The cohort was unpublished: nothing more to poll.
            setGone(true);
            setOffline(false);
            return;
          }
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          next = (await response.json()) as Hh69Availability;
        }
        if (stopped || own.signal.aborted) return;
        apply(next);
        setOffline(false);
      } catch {
        if (stopped || own.signal.aborted) return;
        setOffline(true);
      }
      schedule(nextDelay());
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") schedule(0);
      else {
        window.clearTimeout(timer);
        controller?.abort();
      }
    };
    const onOnline = () => schedule(0);
    const onOffline = () => setOffline(true);

    reloadRef.current = () => schedule(0);
    schedule(nextDelay());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      controller?.abort();
      reloadRef.current = () => undefined;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [cohortId, previewCohort]);

  /** Fetch now (e.g. the moment registration opens, or after a "full" answer). */
  const reload = useCallback(() => reloadRef.current(), []);

  /** The server just said this round is full: show it full until the next snapshot says otherwise. */
  const markFull = useCallback((roundId: string) => {
    const patch = (snapshot: Hh69Availability): Hh69Availability => ({
      ...snapshot,
      rounds: snapshot.rounds.map((round) => (round.id === roundId ? { ...round, booked: Math.max(round.booked, round.capacity) } : round)),
    });
    latest.current = patch(latest.current);
    setData((current) => patch(current));
  }, []);

  return { data, flash, gone, markFull, offline, reload };
}
