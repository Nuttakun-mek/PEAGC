import { describe, expect, it } from "vitest";

import {
  hh69AddClock,
  hh69ClockMinutes,
  hh69DateChip,
  hh69DateReadout,
  hh69DateTimeReadout,
  hh69Clock,
  hh69DurationLabel,
  hh69SpanLabel,
  hh69WindowSummary,
} from "./when";

describe("clock helpers", () => {
  it("reads and adds to HH:MM", () => {
    expect(hh69ClockMinutes("16:30")).toBe(990);
    expect(hh69ClockMinutes("16:30:00")).toBe(990);
    expect(hh69ClockMinutes("25:00")).toBeNull();
    expect(hh69ClockMinutes("")).toBeNull();
    expect(hh69AddClock("16:30", 90)).toBe("18:00");
    expect(hh69AddClock("23:30", 60)).toBe("");
  });

  it("says how long in Thai", () => {
    expect(hh69DurationLabel(45)).toBe("45 นาที");
    expect(hh69DurationLabel(120)).toBe("2 ชม.");
    expect(hh69DurationLabel(90)).toBe("1 ชม. 30 นาที");
    expect(hh69SpanLabel((19 * 24 + 8) * 3_600_000)).toBe("19 วัน 8 ชั่วโมง");
    expect(hh69SpanLabel(210 * 60_000)).toBe("3 ชั่วโมง 30 นาที");
  });
});

describe("Thai read-outs of picked dates (Buddhist era)", () => {
  it("shows the weekday and the Thai year", () => {
    expect(hh69DateReadout("2026-12-16")).toBe("พุธ 16 ธันวาคม 2569");
    expect(hh69DateChip("2026-12-16")).toBe("พ. 16 ธ.ค. 69");
    expect(hh69DateTimeReadout("2026-12-01T09:00")).toBe("อังคาร 1 ธันวาคม 2569 · 09:00 น.");
    expect(hh69DateReadout("")).toBe("");
    expect(hh69DateTimeReadout("2026-12-01T")).toBe("");
  });
});

describe("registration window summary", () => {
  it("gives the length, or blocks a window that ends before it starts", () => {
    expect(hh69WindowSummary("2026-12-01T09:00", "2026-12-20T17:00")).toEqual({ text: "เปิดรับ 19 วัน 8 ชั่วโมง", tone: "info" });
    expect(hh69WindowSummary("2026-12-20T17:00", "2026-12-01T09:00").tone).toBe("danger");
    expect(hh69WindowSummary("", "").text).toBe("เปิดรับทันทีเมื่อเผยแพร่ และไม่ปิดเอง");
    expect(hh69WindowSummary("", "2026-12-20T17:00").text).toContain("ปิดเองตามเวลาที่ตั้ง");
  });
});

describe("time picker values", () => {
  it("pads hours and minutes", () => {
    expect(hh69Clock(7, 0)).toBe("07:00");
    expect(hh69Clock(17, 45)).toBe("17:45");
  });
});
