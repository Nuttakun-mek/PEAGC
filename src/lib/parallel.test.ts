import { describe, expect, it } from "vitest";

import { forEachFew } from "./parallel";

describe("forEachFew", () => {
  it("does every item once, never more at a time than asked", async () => {
    const items = Array.from({ length: 25 }, (_, index) => index);
    const done: number[] = [];
    let running = 0;
    let most = 0;
    await forEachFew(
      items,
      async (item) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, item % 3));
        running -= 1;
        done.push(item);
      },
      4,
    );
    expect(done.sort((a, b) => a - b)).toEqual(items);
    expect(most).toBe(4);
  });

  it("has nothing to do for an empty list, and passes an error on", async () => {
    await expect(forEachFew([], async () => {})).resolves.toBeUndefined();
    await expect(forEachFew([1, 2], async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
  });
});
