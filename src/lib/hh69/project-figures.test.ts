import { describe, expect, it } from "vitest";

import { lessonUsageByProgram } from "@/lib/reports/aggregate";
import { coachTeachingHours, lessonTotals } from "@/lib/reports/lessons";

import { type ProjectClassFigures, classDate, classTime, projectOverview, projectReportRows } from "./project-figures";

const now = Date.parse("2026-12-21T12:00:00Z"); // 19:00 in Bangkok
const row = (id: string, starts: string, more: Partial<ProjectClassFigures> = {}): ProjectClassFigures => ({
  absent: 0,
  came: 0,
  capacity: 2,
  coach_id: "c1",
  coach_name: "โปรเอ",
  cohort_id: "p1",
  ends_at: new Date(Date.parse(starts) + 3_600_000).toISOString(),
  id,
  open_absent: 0,
  starts_at: starts,
  status: "scheduled",
  title: "โครงการ",
  unmarked: 0,
  ...more,
});

describe("projectOverview", () => {
  const rows = [
    row("old", "2026-12-10T10:00:00Z", { absent: 1, came: 1, open_absent: 1 }),
    row("forgotten", "2026-12-18T10:00:00Z", { came: 1, unmarked: 1 }),
    row("missed", "2026-12-19T10:00:00Z", { absent: 2, open_absent: 1 }),
    row("today done", "2026-12-21T09:00:00Z", { came: 2 }),
    row("today late", "2026-12-21T13:00:00Z", { unmarked: 2 }),
    row("today off", "2026-12-21T14:00:00Z", { status: "cancelled", unmarked: 2 }),
    row("nobody", "2026-12-20T10:00:00Z"),
    // 00:30 on the 22nd in Bangkok, still the 21st in UTC
    row("tomorrow", "2026-12-21T17:30:00Z", { unmarked: 1 }),
  ];
  const figures = projectOverview(rows, now);

  it("counts today by the Bangkok calendar, without cancelled or empty classes", () => {
    expect(figures.today).toEqual({ checked: 1, classes: 2, people: 4 });
    expect(figures.seatsAhead).toBe(3);
  });
  it("lists classes that are over and not ticked off", () => {
    expect(figures.unchecked.map((item) => item.id)).toEqual(["forgotten"]);
  });
  it("adds up absences of seven days", () => {
    expect(figures).toMatchObject({ absent: 2, openAbsent: 1 });
  });
});

describe("projectReportRows", () => {
  const rows = [
    row("a", "2026-12-20T10:00:00Z", { absent: 1, came: 1 }),
    row("b", "2026-12-23T10:00:00Z", { unmarked: 2 }),
    row("off", "2026-12-24T10:00:00Z", { status: "cancelled", unmarked: 1 }),
    row("empty", "2026-12-25T10:00:00Z"),
  ];
  const report = projectReportRows(rows);

  it("counts seats and absences like a course", () => {
    const usage = lessonUsageByProgram(report.slots, report.bookings);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ booked: 4, noShow: 1, programName: "โครงการ", seats: 4, slots: 2 });
    expect(lessonTotals(usage).noShowRate).toBe(0.5);
  });
  it("counts teaching hours, not of cancelled or empty classes", () => {
    expect(coachTeachingHours(report.coachSlots, "2026-12-21")).toMatchObject([{ plannedMinutes: 60, slots: 2, taughtMinutes: 60 }]);
  });
  it("uses Bangkok dates and times", () => {
    expect([classDate("2026-12-21T17:30:00Z"), classTime("2026-12-21T17:30:00Z")]).toEqual(["2026-12-22", "00:30"]);
  });
});
