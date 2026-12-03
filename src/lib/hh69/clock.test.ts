import { describe, expect, it } from "vitest";

import { hh69BestOffset, hh69ClockOffset, hh69FormatCountdown, hh69MsUntil } from "./clock";

describe("hh69ClockOffset", () => {
  it("compares the server clock with the middle of the round trip", () => {
    // Sent at 1000, received at 1200 (device clock); the server said 6100 → device is 5000 ms behind.
    expect(hh69ClockOffset(6100, 1000, 1200)).toBe(5000);
    // Device ahead of the server.
    expect(hh69ClockOffset(10_000, 12_000, 12_100)).toBe(-2050);
    expect(hh69ClockOffset(1050, 1000, 1100)).toBe(0);
  });

  it("keeps the sample with the shortest round trip", () => {
    expect(
      hh69BestOffset([
        { offset: 900, rtt: 400 },
        { offset: 1010, rtt: 60 },
        { offset: 1200, rtt: 250 },
      ]),
    ).toBe(1010);
    expect(hh69BestOffset([])).toBeNull();
    expect(hh69BestOffset([{ offset: Number.NaN, rtt: 10 }, { offset: 5, rtt: -1 }])).toBeNull();
  });
});

describe("hh69MsUntil", () => {
  it("measures against the given (server) time", () => {
    const now = Date.parse("2026-12-10T09:59:50+07:00");
    expect(hh69MsUntil("2026-12-10T10:00:00+07:00", now)).toBe(10_000);
    expect(hh69MsUntil("2026-12-10T09:59:00+07:00", now)).toBe(-50_000);
    expect(hh69MsUntil(null, now)).toBeNull();
    expect(hh69MsUntil("not a date", now)).toBeNull();
  });
});

describe("hh69FormatCountdown", () => {
  it("formats hh:mm:ss and adds days past 24 hours", () => {
    expect(hh69FormatCountdown(65_000)).toBe("00:01:05");
    expect(hh69FormatCountdown(3_600_000)).toBe("01:00:00");
    expect(hh69FormatCountdown(23 * 3_600_000 + 59 * 60_000 + 59_000)).toBe("23:59:59");
    expect(hh69FormatCountdown(2 * 86_400_000 + 3 * 3_600_000 + 4 * 60_000 + 5_000)).toBe("2 วัน 03:04:05");
  });

  it("rounds seconds up so 00:00:00 means open", () => {
    expect(hh69FormatCountdown(100)).toBe("00:00:01");
    expect(hh69FormatCountdown(1000)).toBe("00:00:01");
    expect(hh69FormatCountdown(1001)).toBe("00:00:02");
    expect(hh69FormatCountdown(0)).toBe("00:00:00");
    expect(hh69FormatCountdown(-5000)).toBe("00:00:00");
    expect(hh69FormatCountdown(Number.NaN)).toBe("00:00:00");
  });
});
