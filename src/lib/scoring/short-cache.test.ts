import { describe, expect, it, vi } from "vitest";

import { shortCache } from "@/lib/scoring/short-cache";

describe("shortCache", () => {
  it("shares one computation while it runs and for a few seconds after", async () => {
    let now = 0;
    const read = shortCache<number>({ clock: () => now, ttlMs: 4000 });
    let finish: (value: number) => void = () => undefined;
    const load = vi.fn(() => new Promise<number>((resolve) => (finish = resolve)));
    const first = read("event", load);
    now = 10_000;
    const second = read("event", load);
    finish(1);
    expect(await Promise.all([first, second])).toEqual([1, 1]);
    now = 13_999;
    expect(await read("event", load)).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("computes again once the seconds are over, and for another key", async () => {
    let now = 0;
    const read = shortCache<number>({ clock: () => now, ttlMs: 4000 });
    let count = 0;
    const load = async () => (count += 1);
    expect(await read("a", load)).toBe(1);
    expect(await read("b", load)).toBe(2);
    now = 4000;
    expect(await read("a", load)).toBe(3);
  });

  it("does not remember a failure", async () => {
    const read = shortCache<string>({ ttlMs: 4000 });
    await expect(read("a", () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(await read("a", async () => "up")).toBe("up");
  });

  it("forgets the oldest entries first", async () => {
    const read = shortCache<string>({ clock: () => 0, max: 2, ttlMs: 4000 });
    const load = vi.fn(async () => "value");
    await read("a", load);
    await read("b", load);
    await read("c", load);
    await read("b", load);
    expect(load).toHaveBeenCalledTimes(3);
    await read("a", load);
    expect(load).toHaveBeenCalledTimes(4);
  });
});
