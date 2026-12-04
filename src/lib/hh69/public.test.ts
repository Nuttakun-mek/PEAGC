import { describe, expect, it } from "vitest";

import { hh69CodeFromDbError, hh69ErrorMessage } from "./errors";
import {
  hh69BangkokDay,
  hh69CohortPhase,
  hh69DiffAvailability,
  hh69FormatConfirmedAt,
  hh69LostRoundsMessage,
  hh69ProjectSettings,
  hh69ResolveBookingError,
  hh69RoundLabel,
  hh69RoundStatus,
  hh69RoundTime,
  hh69SeatsLeft,
} from "./public";
import { hh69PublicSampleAvailability, hh69PublicSampleCohort } from "./sample";
import type { Hh69AvailabilityRound } from "./types";

const round = (id: string, booked: number, capacity = 8, extra: Partial<Hh69AvailabilityRound> = {}): Hh69AvailabilityRound => ({
  booked,
  capacity,
  coach: "โค้ชเอก",
  ends_at: "2026-12-20T12:00:00.000Z", // 19:00 Bangkok
  id,
  is_open: true,
  location: "สนามไดรฟ์",
  starts_at: "2026-12-20T10:30:00.000Z", // 17:30 Bangkok, Sunday
  ...extra,
});

describe("round labels and times (Asia/Bangkok)", () => {
  it("shows the Bangkok clock time and day", () => {
    expect(hh69RoundTime(round("a", 0))).toBe("17:30–19:00 น.");
    // A class group is named by its weekday and time (it meets every week), not by its first date.
    expect(hh69RoundLabel(round("a", 0))).toBe("กลุ่มทุกวันอาทิตย์ · 17:30–19:00 น. (โค้ชเอก)");
    expect(hh69RoundLabel(round("a", 0, 8, { coach: " " }))).toBe("กลุ่มทุกวันอาทิตย์ · 17:30–19:00 น.");
    // 23:30 UTC on the 19th is already the 20th in Bangkok.
    expect(hh69BangkokDay("2026-12-19T23:30:00.000Z")).toBe("2026-12-20");
    expect(hh69FormatConfirmedAt("2026-12-01T03:00:03.456Z")).toBe("1 ธ.ค. 69 · 10:00:03 น.");
  });
});

describe("hh69CohortPhase / hh69RoundStatus", () => {
  const now = Date.parse("2026-12-01T10:00:00+07:00");
  const auto = { close_at: "2026-12-05T17:00:00+07:00", mode: "auto" as const, open_at: "2026-12-01T10:00:00+07:00" };

  it("follows the mode and the window (open at exactly open_at, closed at close_at)", () => {
    expect(hh69CohortPhase(auto, now - 1)).toBe("before");
    expect(hh69CohortPhase(auto, now)).toBe("open");
    expect(hh69CohortPhase(auto, Date.parse(auto.close_at))).toBe("after");
    expect(hh69CohortPhase({ ...auto, mode: "open" }, now - 86_400_000)).toBe("open");
    expect(hh69CohortPhase({ ...auto, mode: "closed" }, now)).toBe("closed");
    expect(hh69CohortPhase({ close_at: null, mode: "auto", open_at: null }, now)).toBe("open");
  });

  it("says why a round can't be picked; full/closed win over the phase", () => {
    expect(hh69RoundStatus(round("a", 3), "open")).toBe("open");
    expect(hh69RoundStatus(round("a", 8), "open")).toBe("full");
    expect(hh69RoundStatus(round("a", 3, 8, { is_open: false }), "open")).toBe("closed");
    expect(hh69RoundStatus(round("a", 3), "before")).toBe("waiting");
    expect(hh69RoundStatus(round("a", 8), "before")).toBe("full");
    expect(hh69RoundStatus(round("a", 3), "after")).toBe("ended");
    expect(hh69SeatsLeft(round("a", 3))).toBe(5);
    expect(hh69SeatsLeft(round("a", 9))).toBe(0);
  });
});

describe("hh69DiffAvailability", () => {
  const prev = { rounds: [round("a", 3), round("b", 7), round("c", 1), round("d", 0)] };

  it("lists rounds whose numbers changed and selected rounds that became full or closed", () => {
    const next = { rounds: [round("a", 3), round("b", 8), round("c", 2), round("d", 0, 8, { is_open: false })] };
    expect(hh69DiffAvailability(prev, next, ["b", "a", "d"])).toEqual({
      becameClosed: ["d"],
      becameFull: ["b"],
      changed: ["b", "c", "d"],
    });
  });

  it("notices capacity changes and removed rounds, ignores new rounds", () => {
    const next = { rounds: [round("a", 3, 3), round("b", 7), round("e", 0)] };
    const diff = hh69DiffAvailability(prev, next, ["a", "c"]);
    expect(diff.changed).toEqual(["a"]);
    expect(diff.becameFull).toEqual(["a"]);
    expect(diff.becameClosed).toEqual(["c"]);
  });

  it("is empty when nothing changed, and works without a previous snapshot", () => {
    expect(hh69DiffAvailability(prev, prev, ["a"])).toEqual({ becameClosed: [], becameFull: [], changed: [] });
    expect(hh69DiffAvailability(null, prev, [])).toEqual({ becameClosed: [], becameFull: [], changed: [] });
  });

  it("explains the lost picks with the round label", () => {
    const rounds = [round("b", 8)];
    expect(hh69LostRoundsMessage({ becameClosed: [], becameFull: ["b"] }, rounds)).toBe(
      "กลุ่มทุกวันอาทิตย์ · 17:30–19:00 น. (โค้ชเอก) เพิ่งเต็มเพราะมีผู้ยืนยันก่อน กรุณาเลือกกลุ่มอื่น",
    );
    expect(hh69LostRoundsMessage({ becameClosed: ["x"], becameFull: [] }, rounds)).toBe("กลุ่มที่เลือก เพิ่งปิดรับ กรุณาเลือกกลุ่มอื่น");
  });
});

describe("booking errors", () => {
  const rounds = [round("r1", 8)];

  it("maps PostgREST P0001 messages to codes and everything else to ERROR", () => {
    expect(hh69CodeFromDbError({ code: "P0001", message: "FULL" })).toBe("FULL");
    expect(hh69CodeFromDbError({ code: "P0001", message: "TERMS_CHANGED" })).toBe("TERMS_CHANGED");
    expect(hh69CodeFromDbError({ code: "P0001", message: "SOMETHING_ELSE" })).toBe("ERROR");
    expect(hh69CodeFromDbError({ code: "23505", message: "duplicate key" })).toBe("ERROR");
    expect(hh69CodeFromDbError(null)).toBe("ERROR");
  });

  it("replaces {round} with the round label for FULL and deselects it", () => {
    const view = hh69ResolveBookingError("FULL", "r1", rounds);
    expect(view.message).toBe("กลุ่มทุกวันอาทิตย์ · 17:30–19:00 น. (โค้ชเอก) เต็มแล้วระหว่างที่คุณกำลังยืนยัน กรุณาเลือกกลุ่มอื่น");
    expect(view.step).toBe(3);
    expect(view.deselect).toEqual(["r1"]);
    expect(hh69ResolveBookingError("FULL", "unknown", rounds).message.startsWith("กลุ่มที่เลือก เต็มแล้ว")).toBe(true);
  });

  it("sends INVALID / NOT_MEMBER / DUP back to step 1 with the fields to mark", () => {
    expect(hh69ResolveBookingError("INVALID", "phone", rounds)).toMatchObject({ fields: ["phone"], message: "ข้อมูลเบอร์โทรศัพท์ไม่ถูกต้อง", step: 1 });
    expect(hh69ResolveBookingError("INVALID", "bogus", rounds).fields).toEqual([]);
    expect(hh69ResolveBookingError("NOT_MEMBER", undefined, rounds)).toMatchObject({ fields: ["emp_id", "member_no"], step: 1 });
    expect(hh69ResolveBookingError("DUP", "GC-000012", rounds).message).toContain("(GC-000012)");
  });

  it("clears the terms tick for TERMS_CHANGED and keeps BOT/NETWORK on step 4", () => {
    expect(hh69ResolveBookingError("TERMS_CHANGED", undefined, rounds)).toMatchObject({ clearTerms: true, step: 2 });
    expect(hh69ResolveBookingError("BOT", undefined, rounds).step).toBe(4);
    expect(hh69ResolveBookingError("NETWORK", undefined, rounds).step).toBe(4);
    expect(hh69ResolveBookingError("ROUND_CLOSED", "r1", rounds)).toMatchObject({ deselect: ["r1"], step: 3 });
    expect(hh69ErrorMessage("NOT_FOUND").step).toBe("home");
  });
});

describe("public sample (bypass preview)", () => {
  it("opens after the countdown variant's open time and fills seats tick by tick", () => {
    const now = Date.parse("2026-12-03T09:00:20+07:00");
    const before = hh69PublicSampleCohort("before", now);
    expect(hh69CohortPhase(before, now)).toBe("before");
    expect(Date.parse(before.open_at ?? "") - now).toBeGreaterThanOrEqual(90_000);

    const open = hh69PublicSampleCohort("open", now);
    const first = hh69PublicSampleAvailability(open, now, 0);
    const later = hh69PublicSampleAvailability(open, now + 30_000, 10);
    expect(first.rounds.map((r) => r.starts_at)).toEqual(later.rounds.map((r) => r.starts_at));
    expect(hh69DiffAvailability(first, later, []).changed.length).toBeGreaterThan(0);
    expect(later.rounds.every((r) => r.booked <= r.capacity)).toBe(true);
  });
});

describe("project page text", () => {
  const shared = { contact_text: "ติดต่อชมรม", page_title: "สมัครเรียนกอล์ฟ" };

  it("uses the project's own title and contact line", () => {
    expect(hh69ProjectSettings({ contact_text: "โทร 1234", page_title: "โครงการกอล์ฟคนละครึ่ง" }, shared)).toEqual({
      contact_text: "โทร 1234",
      page_title: "โครงการกอล์ฟคนละครึ่ง",
    });
  });

  it("keeps a blank contact line blank and falls back for a blank or missing title", () => {
    expect(hh69ProjectSettings({ contact_text: "", page_title: "  " }, shared)).toEqual({ contact_text: "", page_title: "สมัครเรียนกอล์ฟ" });
    expect(hh69ProjectSettings({}, shared)).toEqual(shared);
  });
});
