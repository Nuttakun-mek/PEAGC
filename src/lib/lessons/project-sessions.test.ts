import { describe, expect, it } from "vitest";

import { mondayOf, toProjectSession } from "./project-sessions";

const row = {
  capacity: 2,
  coach_name: null,
  cohort_id: "c1",
  cohorts: { title: "กอล์ฟคนละครึ่ง รุ่น 1" },
  ends_at: "2026-12-27T13:00:00+00:00",
  id: "s1",
  kind: "regular",
  seats: [{ status: "booked" }, { status: "cancelled" }, { status: "attended" }],
  starts_at: "2026-12-27T12:00:00+00:00",
  status: "scheduled",
};

describe("project sessions in the lesson calendar", () => {
  it("finds the Monday of a week, Sunday belonging to the week before", () => {
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
  });

  it("shows Bangkok time, counts seats that are not cancelled, and links to the project's week", () => {
    expect(toProjectSession(row)).toMatchObject({
      date: "2026-12-27",
      end_time: "20:00",
      href: "/admin/enroll/c1?tab=sessions&week=2026-12-21#session-s1",
      start_time: "19:00",
      taken: 2,
      title: "กอล์ฟคนละครึ่ง รุ่น 1",
    });
  });
});
