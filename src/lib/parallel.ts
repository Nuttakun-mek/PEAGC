/** Runs `work` for every item, a few at a time: quicker than one after the other, without flooding the database. */
export async function forEachFew<Item>(items: readonly Item[], work: (item: Item) => Promise<void>, atOnce = 8) {
  const waiting = items.values();
  // Every runner takes the next item from the same iterator.
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      for (const item of waiting) await work(item);
    }),
  );
}
