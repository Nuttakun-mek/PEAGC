import { describe, expect, it } from "vitest";

import {
  hh69AddDays,
  hh69BangkokClock,
  hh69BangkokDate,
  hh69BangkokStamp,
  hh69FromDateAndTime,
  hh69FromDatetimeLocal,
  hh69ToBangkokIso,
  hh69ToDatetimeLocal,
} from "./admin";

describe("datetime-local (Bangkok wall time) → +07:00", () => {
  it("appends +07:00 and means the right instant", () => {
    expect(hh69FromDatetimeLocal("2026-12-01T09:00")).toBe("2026-12-01T09:00:00+07:00");
    expect(Date.parse(hh69FromDatetimeLocal("2026-12-01T09:00") as string)).toBe(Date.parse("2026-12-01T02:00:00Z"));
    expect(hh69FromDatetimeLocal("2026-12-01T09:00:30")).toBe("2026-12-01T09:00:30+07:00");
  });

  it("returns null for empty and undefined for invalid values", () => {
    expect(hh69FromDatetimeLocal("")).toBeNull();
    expect(hh69FromDatetimeLocal(null)).toBeNull();
    expect(hh69FromDatetimeLocal("2026-02-30T09:00")).toBeUndefined();
    expect(hh69FromDatetimeLocal("2026-12-01T25:00")).toBeUndefined();
    expect(hh69FromDatetimeLocal("01/12/2026 09:00")).toBeUndefined();
  });
});

describe("+07:00 / UTC instant → datetime-local", () => {
  it("shows Bangkok wall time whatever offset the database returns", () => {
    expect(hh69ToDatetimeLocal("2026-12-01T02:00:00+00:00")).toBe("2026-12-01T09:00");
    expect(hh69ToDatetimeLocal("2026-12-01T09:00:00+07:00")).toBe("2026-12-01T09:00");
    expect(hh69ToDatetimeLocal("2026-12-31T17:30:00Z")).toBe("2027-01-01T00:30");
    expect(hh69ToDatetimeLocal(null)).toBe("");
  });

  it("round-trips", () => {
    const iso = hh69FromDatetimeLocal("2026-12-20T17:00") as string;
    expect(hh69ToDatetimeLocal(iso)).toBe("2026-12-20T17:00");
    expect(hh69ToBangkokIso("2026-12-20T10:00:00Z")).toBe("2026-12-20T17:00:00+07:00");
  });
});

describe("date + time inputs", () => {
  it("joins a date input and a time input in Bangkok", () => {
    expect(hh69FromDateAndTime("2026-12-12", "08:00")).toBe("2026-12-12T08:00:00+07:00");
    expect(hh69FromDateAndTime("2026-12-12", "")).toBeUndefined();
    expect(hh69FromDateAndTime("2026-13-12", "08:00")).toBeUndefined();
  });

  it("splits an instant back into Bangkok date and clock", () => {
    expect(hh69BangkokDate("2026-12-11T18:00:00Z")).toBe("2026-12-12");
    expect(hh69BangkokClock("2026-12-11T18:00:00Z")).toBe("01:00");
    expect(hh69BangkokClock("2026-12-01T02:00:03.5Z", { seconds: true })).toBe("09:00:03");
  });

  it("keeps milliseconds of Postgres microsecond timestamps in the export stamp", () => {
    expect(hh69BangkokStamp("2026-12-01T02:00:00.123456+00:00")).toBe("2026-12-01 09:00:00.123");
    expect(hh69BangkokStamp(null)).toBe("");
  });

  it("adds whole days keeping the wall time", () => {
    expect(hh69AddDays("2026-12-28T08:00:00+07:00", 7)).toBe("2027-01-04T08:00:00+07:00");
  });
});
