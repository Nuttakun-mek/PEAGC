import { describe, expect, it } from "vitest";

import { parseCoachOpenForm, parseCoachOpenSettings } from "./coach-open";

const program = "11111111-1111-4111-8111-111111111111";
const venue = "22222222-2222-4222-8222-222222222222";
const settings = { daysAhead: 30, maxSeats: 4 };
const base = { capacity: "2", date: "2026-12-30", end: "10:00", programId: program, start: "09:00" };

function parse(patch: Record<string, string>, nowTime = "08:00") {
  return parseCoachOpenForm({ ...base, ...patch }, settings, "2026-12-27", nowTime);
}

describe("parseCoachOpenForm", () => {
  it("reads a good round", () => {
    expect(parse({ bayLabel: " ช่อง 2 ", note: " นำไม้มาเอง ", venueId: venue })).toEqual({
      value: { bayLabel: "2", capacity: 2, date: "2026-12-30", end: "10:00", note: "นำไม้มาเอง", start: "09:00", target: { kind: "club", programId: program }, venueId: venue },
    });
  });

  it("drops the bay without a venue", () => {
    expect(parse({ bayLabel: "ช่อง 2" })).toMatchObject({ value: { bayLabel: null, venueId: null } });
  });

  it("refuses a bad course, date or time", () => {
    expect(parse({ programId: "x" })).toEqual({ error: "NO_PROGRAM" });
    expect(parse({ date: "30/12/2026" })).toEqual({ error: "INVALID_DATE" });
    expect(parse({ end: "09:00" })).toEqual({ error: "INVALID_TIME" });
    expect(parse({ end: "09:20" })).toEqual({ error: "INVALID_TIME" });
    expect(parse({ end: "13:30" })).toEqual({ error: "INVALID_TIME" });
  });

  it("refuses the past and too far ahead", () => {
    expect(parse({ date: "2026-12-26" })).toEqual({ error: "SLOT_PAST" });
    expect(parse({ date: "2026-12-27" }, "09:00")).toEqual({ error: "SLOT_PAST" });
    expect(parse({ date: "2026-12-27" }, "08:59")).toMatchObject({ value: { date: "2026-12-27" } });
    expect(parse({ date: "2027-01-26" })).toMatchObject({ value: { date: "2027-01-26" } });
    expect(parse({ date: "2027-01-27" })).toEqual({ error: "TOO_FAR" });
  });

  it("keeps seats within the club's limit", () => {
    expect(parse({ capacity: "0" })).toEqual({ error: "INVALID_SEATS" });
    expect(parse({ capacity: "5" })).toEqual({ error: "INVALID_SEATS" });
    expect(parse({ capacity: "1.5" })).toEqual({ error: "INVALID_SEATS" });
  });
});

describe("parseCoachOpenForm for a project make-up class", () => {
  const cohort = "33333333-3333-4333-8333-333333333333";
  it("needs no course, only the project", () => {
    expect(parse({ programId: "", target: cohort })).toMatchObject({ value: { target: { cohortId: cohort, kind: "project" } } });
    expect(parse({ target: "half-half" })).toEqual({ error: "NO_PROJECT" });
  });
  it("caps seats at 20 for a project class", () => {
    const wide = (capacity: string) => parseCoachOpenForm({ ...base, capacity, target: cohort }, { daysAhead: 30, maxSeats: 50 }, "2026-12-27", "08:00");
    expect(wide("20")).toMatchObject({ value: { capacity: 20 } });
    expect(wide("21")).toEqual({ error: "INVALID_SEATS" });
  });
});

describe("parseCoachOpenSettings", () => {
  it("is off with defaults when nothing is saved", () => {
    expect(parseCoachOpenSettings(null)).toEqual({ available: true, daysAhead: 60, maxSeats: 6, open: false });
  });
  it("clamps saved numbers", () => {
    expect(parseCoachOpenSettings({ coach_open_days_ahead: 999, coach_open_max_seats: 0, coach_self_open: true })).toEqual({
      available: true,
      daysAhead: 180,
      maxSeats: 1,
      open: true,
    });
  });
});
