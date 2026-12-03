import { describe, expect, it } from "vitest";

import { hh69AdminCohortPhase, hh69FilterBookings, hh69Kpis, hh69SeatPercent } from "./admin";
import { hh69AdminSample } from "./admin-sample";

const rounds = [
  { booked: 6, capacity: 6, is_open: true },
  { booked: 2, capacity: 8, is_open: true },
  { booked: 1, capacity: 6, is_open: false },
];

describe("hh69Kpis", () => {
  it("counts seats, free seats in open rounds, applicants and full rounds", () => {
    const bookings = [
      { cancelled_at: null, emp_id: "500123" },
      { cancelled_at: null, emp_id: "500123 " },
      { cancelled_at: null, emp_id: "a-77" },
      { cancelled_at: null, emp_id: "A-77" },
      { cancelled_at: null, emp_id: "500200" },
      { cancelled_at: "2026-12-02T00:00:00Z", emp_id: "500999" },
    ];
    expect(hh69Kpis(rounds, bookings)).toEqual({
      applicants: 3,
      booked: 9,
      capacity: 20,
      fullRounds: 1,
      remaining: 6,
      rounds: 3,
    });
  });

  it("is all zeros for an empty cohort", () => {
    expect(hh69Kpis([], [])).toEqual({ applicants: 0, booked: 0, capacity: 0, fullRounds: 0, remaining: 0, rounds: 0 });
  });

  it("matches the sample data (booked = active bookings per round)", () => {
    const sample = hh69AdminSample(null);
    const kpis = hh69Kpis(sample.rounds, sample.bookings);
    expect(kpis.booked).toBe(sample.bookings.filter((row) => !row.cancelled_at).length);
    expect(kpis.fullRounds).toBeGreaterThanOrEqual(1);
  });
});

describe("hh69SeatPercent", () => {
  it("is capped at 100", () => {
    expect(hh69SeatPercent({ booked: 3, capacity: 6 })).toBe(50);
    expect(hh69SeatPercent({ booked: 6, capacity: 6 })).toBe(100);
    expect(hh69SeatPercent({ booked: 0, capacity: 0 })).toBe(0);
  });
});

describe("hh69FilterBookings", () => {
  const { bookings } = hh69AdminSample(null);
  const active = bookings.filter((row) => !row.cancelled_at);

  it("hides cancelled rows unless asked", () => {
    expect(hh69FilterBookings(bookings, { q: "", roundId: null, showCancelled: false })).toHaveLength(active.length);
    expect(hh69FilterBookings(bookings, { q: "", roundId: null, showCancelled: true })).toHaveLength(bookings.length);
  });

  it("finds by name, nickname, employee code, phone and ref", () => {
    const target = active[0];
    const find = (q: string) => hh69FilterBookings(bookings, { q, roundId: null, showCancelled: true }).map((row) => row.ref);
    expect(find(target.first_name)).toContain(target.ref);
    expect(find(target.nickname ?? "")).toContain(target.ref);
    expect(find(target.emp_id)).toContain(target.ref);
    expect(find(target.ref.toLowerCase())).toContain(target.ref);
    expect(find(`${target.phone.slice(0, 3)}-${target.phone.slice(3, 6)}-${target.phone.slice(6)}`)).toContain(target.ref);
  });

  it("filters one round", () => {
    const roundId = active[0].round_id;
    const rows = hh69FilterBookings(bookings, { q: "", roundId, showCancelled: false });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.round_id === roundId)).toBe(true);
  });
});

describe("hh69AdminCohortPhase", () => {
  const base = { close_at: "2026-12-20T17:00:00+07:00", is_published: true, mode: "auto" as const, open_at: "2026-12-01T09:00:00+07:00" };
  it("follows the window in auto mode", () => {
    expect(hh69AdminCohortPhase(base, Date.parse("2026-12-01T08:59:59+07:00")).key).toBe("scheduled");
    expect(hh69AdminCohortPhase(base, Date.parse("2026-12-01T09:00:00+07:00")).key).toBe("open");
    expect(hh69AdminCohortPhase(base, Date.parse("2026-12-20T17:00:00+07:00")).key).toBe("ended");
  });

  it("puts draft and manual modes first", () => {
    expect(hh69AdminCohortPhase({ ...base, is_published: false }, 0).key).toBe("draft");
    expect(hh69AdminCohortPhase({ ...base, mode: "open" }, Date.parse("2030-01-01")).key).toBe("open");
    expect(hh69AdminCohortPhase({ ...base, mode: "closed" }, Date.parse("2026-12-05")).key).toBe("closed");
  });
});
