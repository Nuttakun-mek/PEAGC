/**
 * Keeps an answer for a few seconds and lets everybody who asks meanwhile share one computation.
 * In this server's memory only, never per person.
 *
 * Why not `unstable_cache`: it hands out an entry of any age while it refreshes it in the
 * background (node_modules/next/dist/docs, unstable_cache), so the first visitor after a quiet hour
 * would see an hour-old leaderboard. Here an entry is simply gone after `ttlMs`.
 */
export function shortCache<T>({ clock = Date.now, max = 50, ttlMs }: { clock?: () => number; max?: number; ttlMs: number }) {
  type Entry = { doneAt: number | null; value: Promise<T> };
  const entries = new Map<string, Entry>();

  return function read(key: string, load: () => Promise<T>): Promise<T> {
    const known = entries.get(key);
    if (known && (known.doneAt === null || clock() - known.doneAt < ttlMs)) return known.value;

    const entry: Entry = { doneAt: null, value: load() };
    entries.delete(key);
    entries.set(key, entry);
    // Oldest first out; one event is one key, so this only matters after many events.
    for (const oldest of entries.keys()) {
      if (entries.size <= max) break;
      entries.delete(oldest);
    }
    entry.value.then(
      () => {
        entry.doneAt = clock();
      },
      () => {
        // A failed load is not an answer: the next visitor tries again.
        if (entries.get(key) === entry) entries.delete(key);
      },
    );
    return entry.value;
  };
}
