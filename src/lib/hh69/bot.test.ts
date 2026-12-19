import { afterEach, describe, expect, it, vi } from "vitest";

import { hh69IsBot } from "./bot";

describe("hh69IsBot", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks only on an explicit bot verdict", async () => {
    expect(await hh69IsBot(async () => ({ isBot: true }))).toBe(true);
    expect(await hh69IsBot(async () => ({ isBot: false }))).toBe(false);
  });

  it("lets the request through (and logs) when the check throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await hh69IsBot(async () => Promise.reject(new Error("OIDC token missing")))).toBe(false);
    expect(log).toHaveBeenCalledOnce();
  });

  it("lets the request through (and logs) when the check hangs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await hh69IsBot(() => new Promise<never>(() => undefined), 20)).toBe(false);
    expect(log).toHaveBeenCalledOnce();
  });
});
