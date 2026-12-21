import { describe, expect, it } from "vitest";

import { isFullClass, mondayOf, shortCoach, toProjectSession, withProjects } from "./project-sessions";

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

  it("names the people still in the class: first name (nickname), the first name alone without one", () => {
    const seat = (first_name: string, nickname: string | null, status = "booked") => ({ bookings: { first_name, nickname }, status });
    expect(toProjectSession({ ...row, seats: [seat("สมชาย", "ชาย"), seat("กมล", null), seat("วิภา", "ภา", "cancelled")] }).learners).toEqual(["กมล", "สมชาย (ชาย)"]);
    expect(toProjectSession({ ...row, seats: [seat("จีรศักดิ์", "-"), seat("นภชสร", " - ")] }).learners).toEqual(["จีรศักดิ์", "นภชสร"]);
    expect(toProjectSession(row).learners).toEqual([]); // names not loaded
  });

  it("says which class of the course it is, and nothing for one outside the schedule", () => {
    const cohorts = { session_count: 10, title: "กอล์ฟคนละครึ่ง รุ่น 1" };
    expect(toProjectSession({ ...row, cohorts, session_index: 5 }).number).toBe("5/10");
    expect(toProjectSession({ ...row, cohorts, kind: "makeup", session_index: null }).number).toBeNull();
  });

  it("is full when every place is taken, never when cancelled", () => {
    const full = toProjectSession(row);
    expect([isFullClass(full), isFullClass({ ...full, taken: 1 }), isFullClass({ ...full, cancelled: true })]).toEqual([true, false, false]);
  });

  it("shortens an instructor's name to what fits in a cell", () => {
    expect(shortCoach("โปรจั๊ม (นายนรินทร์ ตัวอย่าง)")).toBe("โปรจั๊ม");
    expect([shortCoach("ธนพล ใจดี"), shortCoach("(ไม่มีชื่อเล่น)"), shortCoach(null)]).toEqual(["ธนพล ใจดี", "(ไม่มีชื่อเล่น)", null]);
  });

  it("adds project classes to a day's totals, cancelled ones left out", () => {
    const session = toProjectSession(row);
    expect(withProjects({ capacity: 4, slots: 1, taken: 1 }, [session, { ...session, cancelled: true }])).toEqual({ capacity: 6, slots: 2, taken: 3 });
  });
});
