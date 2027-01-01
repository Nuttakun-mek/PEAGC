import { describe, expect, it } from "vitest";

import { REJECTED_KEEP_DAYS, rejectedEraseDate } from "./applicant-erase";

describe("rejectedEraseDate", () => {
  it("is the day of the first 01:00 Bangkok run after 90 days", () => {
    expect(REJECTED_KEEP_DAYS).toBe(90);
    // Turned down 24 Dec 2026 10:00 Bangkok (03:00Z): 90 days later is 24 Mar 2027 10:00, so the run of 25 Mar.
    expect(rejectedEraseDate("2026-12-24T03:00:00Z")).toBe("2027-03-25");
    // Turned down 24 Dec 00:30 Bangkok: 90 days later is 24 Mar 00:30, before that day's 01:00 run.
    expect(rejectedEraseDate("2026-12-23T17:30:00Z")).toBe("2027-03-24");
  });
});
