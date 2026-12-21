import { describe, expect, it } from "vitest";

import { hh69InviteText, hh69MemberState, hh69ShiftDays, type MyProjectLessonRow, myProjects } from "./project-flow";

describe("hh69ShiftDays", () => {
  it("moves by whole weeks to the first class on or after the date asked for", () => {
    // Monday 21 Dec 2026 → Monday 20 Dec 2027
    expect(hh69ShiftDays("2026-12-21", "2027-12-20")).toBe(364);
    // A Wednesday: the next Monday, never earlier than asked
    expect(hh69ShiftDays("2026-12-21", "2027-12-22")).toBe(371);
    expect(hh69ShiftDays("2026-12-21", "2026-12-21")).toBe(0);
  });
  it("refuses dates it cannot read", () => {
    expect(hh69ShiftDays(null, "2027-12-20")).toBeNull();
    expect(hh69ShiftDays("2026-12-21", "")).toBeNull();
  });
});

describe("hh69MemberState", () => {
  const row = { booking_id: "b", linked: true, member_code: "PEAGC-0100", member_id: "m", member_status: "active" };
  it("tells the four cases apart", () => {
    expect(hh69MemberState(undefined).label).toBe("ยังไม่สมัครสมาชิก");
    expect(hh69MemberState(row)).toEqual({ label: "สมาชิก PEAGC-0100", memberId: "m", tone: "success" });
    expect(hh69MemberState({ ...row, linked: false, member_status: "pending_verification" }).label).toBe("รออนุมัติสมาชิก");
    expect(hh69MemberState({ ...row, linked: false }).label).toBe("รอยืนยันการจับคู่");
  });
});

it("does not repeat the word โครงการ in the invitation", () => {
  expect(hh69InviteText("โครงการกอล์ฟ", "https://x/login")).toContain("ผู้เรียนโครงการกอล์ฟ กรุณา");
  expect(hh69InviteText("กอล์ฟ", "https://x/login")).toContain("ผู้เรียนโครงการ กอล์ฟ กรุณา");
});

describe("myProjects", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const row = (over: Partial<MyProjectLessonRow>): MyProjectLessonRow => ({
    booking_id: "b1",
    coach: "โปร",
    ends_at: "2026-12-28T11:00:00Z",
    group_starts_at: "2026-12-21T10:00:00Z",
    kind: "regular",
    location: "สนาม",
    project: "โครงการ",
    seat_id: "s1",
    seat_status: "booked",
    session_count: 4,
    session_index: 2,
    session_status: "scheduled",
    starts_at: "2026-12-28T10:00:00Z",
    ...over,
  });

  it("counts what was attended, what is ahead and what is not placed", () => {
    const [project] = myProjects(
      [
        row({}),
        row({ ends_at: "2026-12-21T11:00:00Z", seat_id: "s0", seat_status: "late", session_index: 1, starts_at: "2026-12-21T10:00:00Z" }),
        row({ ends_at: "2026-12-24T11:00:00Z", seat_id: "s2", seat_status: "absent", session_index: 3, starts_at: "2026-12-24T10:00:00Z" }),
      ],
      now,
    );
    expect(project).toMatchObject({ absent: 1, attended: 1, remaining: 1 });
    expect(project.upcoming.map((lesson) => lesson.id)).toEqual(["s1"]);
    expect(project.lessons.map((lesson) => lesson.id)).toEqual(["s0", "s2", "s1"]);
  });

  it("takes no credit for an extra class or an absence with a make-up", () => {
    const [project] = myProjects(
      [
        row({ ends_at: "2026-12-21T11:00:00Z", makeup_granted: true, seat_id: "s0", seat_status: "absent", session_index: 1, starts_at: "2026-12-21T10:00:00Z" }),
        row({ is_extra: true, kind: "makeup", seat_id: "s1", session_index: null }),
        row({ kind: "makeup", seat_id: "s2", session_index: null, starts_at: "2026-12-29T10:00:00Z" }),
      ],
      now,
    );
    expect(project.remaining).toBe(3); // of 4, only the make-up class is used
    expect(project.lessons.map((lesson) => [lesson.id, lesson.extra, lesson.makeupGranted])).toEqual([["s0", false, true], ["s1", true, false], ["s2", false, false]]);
  });

  it("keeps a project that has no sessions yet", () => {
    expect(myProjects([row({ ends_at: null, seat_id: null, seat_status: null, starts_at: null })], now)).toMatchObject([{ lessons: [], remaining: 4, upcoming: [] }]);
  });
});
