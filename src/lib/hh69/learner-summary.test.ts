import { describe, expect, it } from "vitest";

import { certificateDates, certificateLines } from "./certificate-image";
import { type CourseProgressRow, canRate, certificateFileName, courseSummary, latestUnrated, progressText } from "./learner-summary";
import { type MyProjectLessonRow, myProjects } from "./project-flow";

const DAY = 86_400_000;
const now = Date.parse("2026-12-22T12:00:00Z");

/** One class of a 4-class course, `days` from now (negative = past). */
function row(index: number, days: number, status: string, extra: Partial<MyProjectLessonRow> = {}): MyProjectLessonRow {
  const start = now + days * DAY;
  return {
    booking_id: "b1",
    coach: index % 2 ? "โปร ก" : "โปร ข",
    ends_at: new Date(start + 3_600_000).toISOString(),
    group_starts_at: new Date(now - 30 * DAY).toISOString(),
    kind: "regular",
    location: "สนาม",
    project: "โครงการทดสอบ",
    seat_id: `s${index}`,
    seat_status: status,
    session_count: 4,
    session_index: index,
    session_status: "scheduled",
    starts_at: new Date(start).toISOString(),
    ...extra,
  };
}

const progress = (over: Partial<CourseProgressRow> = {}): CourseProgressRow => ({
  absent: 1,
  attended: 3,
  awaiting_check_in: 0,
  booking_id: "b1",
  cancelled_late: 0,
  first_at: "2026-11-01T02:00:00Z",
  last_at: "2026-12-20T03:00:00Z",
  late: 1,
  learner_name: "ผู้เรียน ทดสอบ",
  makeup_granted: 0,
  remaining: 0,
  required: 4,
  upcoming: 0,
  ...over,
});

describe("courseSummary", () => {
  it("is still running while a class is to come", () => {
    const [project] = myProjects([row(1, -20, "attended"), row(2, -13, "late"), row(3, -6, "absent"), row(4, 1, "booked")], now);
    const summary = courseSummary(project, progress({ attended: 2, upcoming: 1, remaining: 0 }));
    expect(summary.finished).toBe(false);
    expect(progressText(summary)).toBe("เรียนแล้ว 2 จาก 4 คาบ");
    expect(summary.percent).toBe(50);
  });

  it("is not over while a class held is not ticked", () => {
    const [project] = myProjects([row(1, -20, "attended"), row(2, -13, "late"), row(3, -6, "attended"), row(4, -1, "booked")], now);
    expect(courseSummary(project, progress({ awaiting_check_in: 1 })).finished).toBe(false);
    expect(courseSummary(project).finished).toBe(false);
  });

  it("is not over while a class of the course is still to be placed (a make-up)", () => {
    const [project] = myProjects([row(1, -20, "attended"), row(2, -13, "absent", { makeup_granted: true }), row(3, -6, "attended")], now);
    expect(courseSummary(project, progress({ remaining: 1 })).finished).toBe(false);
  });

  it("sums up a finished course: figures, instructors in order, notes, dates", () => {
    const [project] = myProjects(
      [row(1, -20, "attended", { note: "ดีมาก" }), row(2, -13, "late"), row(3, -6, "absent"), row(4, -2, "attended", { note: "จับไม้ถูกแล้ว" })],
      now,
    );
    const summary = courseSummary(project, progress());
    expect(summary).toMatchObject({ absent: 1, came: 3, finished: true, late: 1, onTime: 2, percent: 75, required: 4 });
    expect(summary.coaches).toEqual(["โปร ก", "โปร ข"]);
    expect(summary.notes.map((item) => item.note)).toEqual(["ดีมาก", "จับไม้ถูกแล้ว"]);
    expect(summary.firstAt).toBe("2026-11-01T02:00:00Z");
  });

  it("works from the classes alone when the figures cannot be read", () => {
    const [project] = myProjects([row(1, -20, "attended"), row(2, -13, "late"), row(3, -6, "absent"), row(4, -2, "attended")], now);
    const summary = courseSummary(project);
    expect(summary).toMatchObject({ absent: 1, came: 3, finished: true, late: 1, makeupGranted: 0, required: 4 });
    expect(summary.firstAt).toBe(project.lessons[0].startsAt);
    expect(summary.lastAt).toBe(project.lessons[3].endsAt);
  });

  it("caps the bar at 100% when extra classes count", () => {
    const [project] = myProjects([row(1, -2, "attended")], now);
    expect(courseSummary(project, progress({ attended: 6, required: 4 })).percent).toBe(100);
  });
});

describe("rating window", () => {
  it("opens when a class the learner came to ends, for 7 days", () => {
    const lesson = (endMs: number, status = "attended") => ({ endsAt: new Date(endMs).toISOString(), status });
    expect(canRate(lesson(now - 1000), now)).toBe(true);
    expect(canRate(lesson(now - 7 * DAY), now)).toBe(true);
    expect(canRate(lesson(now - 7 * DAY - 1000), now)).toBe(false);
    expect(canRate(lesson(now + 1000), now)).toBe(false);
    expect(canRate(lesson(now - 1000, "late"), now)).toBe(true);
    expect(canRate(lesson(now - 1000, "absent"), now)).toBe(false);
    expect(canRate(lesson(now - 1000, "booked"), now)).toBe(false);
  });

  it("asks about the latest class not rated yet", () => {
    const projects = myProjects([row(1, -10, "attended"), row(2, -5, "attended"), row(3, -2, "late"), row(4, 2, "booked")], now);
    expect(latestUnrated(projects, {}, now)?.lesson.id).toBe("s3");
    expect(latestUnrated(projects, { s3: { comment: null, seat_id: "s3", stars: 4, updated_at: "" } }, now)?.lesson.id).toBe("s2");
    expect(
      latestUnrated(projects, { s2: { comment: null, seat_id: "s2", stars: 4, updated_at: "" }, s3: { comment: null, seat_id: "s3", stars: 4, updated_at: "" } }, now),
    ).toBeNull();
  });
});

describe("certificate text", () => {
  it("writes the dates as a range, or one day", () => {
    expect(certificateDates("2026-11-01T02:00:00Z", "2026-12-20T03:00:00Z")).toMatch(/^ระหว่างวันที่ .+ ถึง .+/);
    expect(certificateDates("2026-11-01T02:00:00Z", "2026-11-01T03:00:00Z")).toMatch(/^เมื่อวันที่ /);
    expect(certificateDates(null, null)).toBe("");
  });

  it("lists what is on the certificate", () => {
    const lines = certificateLines({
      came: 9,
      clubName: "ชมรมทดสอบ",
      coaches: ["โปร ก"],
      firstAt: null,
      issuedAt: "2026-12-22T05:00:00Z",
      lastAt: null,
      name: "ผู้เรียน ทดสอบ",
      project: "โครงการทดสอบ",
      required: 10,
    });
    expect(lines).toEqual(expect.arrayContaining(["ใบรับรองการเรียน", "ผู้เรียน ทดสอบ", "ได้เข้าเรียน โครงการทดสอบ", "เข้าเรียน 9 จาก 10 คาบ", "ผู้สอน โปร ก"]));
    expect(certificateFileName("2026-12-20T03:00:00Z")).toBe("certificate-2026-12-20.png");
  });
});
