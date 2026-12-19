"use client";

import { useSyncExternalStore } from "react";

/**
 * Small localStorage wrapper for the sign-up page (the applicant's draft and the last booking).
 * Every access is guarded: LINE's in-app browser, private tabs and full storage can throw, and
 * the page must work without it. Read through useSyncExternalStore so the server render and
 * hydration see "nothing stored" and the stored value appears right after.
 */

export const HH69_DRAFT_KEY = "hh69:draft:v1";
export const hh69DoneKey = (cohortId: string) => `hh69:done:v1:${cohortId}`;

const listeners = new Set<() => void>();

export function hh69StorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function hh69StorageSet(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable or full: the page keeps working, the draft just isn't remembered.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The raw stored string (stable between renders), or null on the server / when unavailable. */
export function useHh69Stored(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => hh69StorageGet(key),
    () => null,
  );
}

export function hh69ParseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
