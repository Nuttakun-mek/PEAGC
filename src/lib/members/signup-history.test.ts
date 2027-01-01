import { describe, expect, it } from "vitest";

import type { MyEvent } from "./my-events";
import { type HistoryPackage, type HistoryProject, signupHistory } from "./signup-history";

const today = "2027-01-10";

const event = (changes: Partial<MyEvent> = {}): MyEvent => ({
  ahead: true,
  cancel: null,
  checkedInAt: null,
  date: "2027-01-20",
  division: "ชาย",
  eventId: "event-1",
  fee: 500,
  group: null,
  id: "registration-1",
  name: "คัดตัวทดสอบ",
  onForm: true,
  owesSlip: false,
  pay: "accepted",
  reason: null,
  score: null,
  selection: null,
  signedUpAt: "2027-01-05T03:00:00+00:00",
  situation: "draw",
  status: "paid",
  teeOff: null,
  type: "tournament",
  venue: "สนามทดสอบ",
  ...changes,
});

const project = (changes: Partial<HistoryProject> = {}): HistoryProject => ({
  absent: 1,
  came: 6,
  cohortId: "cohort-1",
  finished: false,
  id: "booking-1",
  required: 10,
  signedUpAt: "2026-11-01T03:00:00Z",
  startsAt: "2026-11-15T03:00:00Z",
  title: "โครงการทดสอบ",
  ...changes,
});

const pack = (changes: Partial<HistoryPackage> = {}): HistoryPackage => ({
  created_at: "2026-12-01T03:00:00+00:00",
  credits_total: 10,
  credits_used: 4,
  enrollment_id: "enrollment-1",
  expires_at: "2027-03-31T16:59:59+00:00",
  package_name: "แพ็กเกจ 10 ครั้ง",
  status: "active",
  ...changes,
});

const history = (input: Partial<Parameters<typeof signupHistory>[0]>) => signupHistory({ bookings: [], events: [], packages: [], projects: [], today, ...input });

describe("signupHistory", () => {
  it("puts competitions, projects, courses and packages in one list, newest first", () => {
    const rows = history({
      bookings: [{ bookedAt: "2026-12-20T03:00:00.123+00:00", course: "พื้นฐานวงสวิง", date: "2027-01-12", status: "booked" }],
      events: [event(), event({ id: "registration-0", signedUpAt: "2026-10-01T03:00:00+00:00" })],
      packages: [pack()],
      projects: [project()],
    });
    expect(rows.map((row) => row.id)).toEqual(["registration-1", "course-พื้นฐานวงสวิง", "enrollment-1", "booking-1", "registration-0"]);
    expect(rows.map((row) => row.group)).toEqual(["event", "lesson", "lesson", "lesson", "event"]);
  });

  it("compares moments, not the way the sources write them", () => {
    const rows = history({ events: [event({ signedUpAt: "2027-01-05T01:00:00+00:00" })], projects: [project({ signedUpAt: "2027-01-05T07:00:00+07:00" })] });
    // 07:00 in Bangkok is 00:00 UTC: an hour before the competition.
    expect(rows.map((row) => row.group)).toEqual(["event", "lesson"]);
  });

  it("puts what has no date last", () => {
    const rows = history({ packages: [pack()], projects: [project({ signedUpAt: null, startsAt: null })] });
    expect(rows.map((row) => row.id)).toEqual(["enrollment-1", "booking-1"]);
  });
});

describe("a competition", () => {
  it("says what came of it", () => {
    const [row] = history({
      events: [event({ checkedInAt: "2027-01-20T00:00:00Z", score: { flight: null, gross: 78, net: 70, points: 36, rank: 3, status: "published" }, selection: "selected", situation: "results", status: "checked_in" })],
    });
    expect(row).toMatchObject({ kind: "แข่งขัน", outcome: "ตัวจริง · อันดับ 3 · สกอร์ 78", state: { label: "ประกาศผลแล้ว", tone: "success" }, title: "คัดตัวทดสอบ" });
    expect(row.detail).toContain("สนามทดสอบ · ประเภทชาย");
    expect(row.link).toEqual({ href: "/member/events/registration-1", label: "ดูรายละเอียดการแข่งขัน" });
  });

  it("leaves out a score that has not been checked", () => {
    const score = { flight: null, gross: 78, net: null, points: null, rank: null, status: "submitted" };
    expect(history({ events: [event({ score })] })[0].outcome).toBeNull();
    expect(history({ events: [event({ score: { ...score, status: "verified" } })] })[0].outcome).toBe("สกอร์ 78");
  });

  it("gives the reason and the way of the money when it was turned down", () => {
    const [row] = history({ events: [event({ pay: "refund-due", reason: "ไม่ตรงเงื่อนไข", situation: "rejected", status: "cancelled" })] });
    expect(row).toMatchObject({ note: "เหตุผล: ไม่ตรงเงื่อนไข · ชมรมจะคืนเงิน", state: { label: "ไม่รับสมัคร", tone: "danger" } });
    expect(history({ events: [event({ pay: "refunded", situation: "withdrawn", status: "cancelled" })] })[0].note).toBe("คืนเงินแล้ว");
  });

  it("leads staff to the staff page", () => {
    expect(history({ events: [event()], query: "?bypass=admin", staff: true })[0].link).toEqual({ href: "/admin/events/event-1?bypass=admin", label: "ไปหน้ากิจกรรม" });
  });
});

describe("lessons", () => {
  it("shows how far a project is", () => {
    expect(history({ projects: [project()] })[0]).toMatchObject({ outcome: "เรียนแล้ว 6 จาก 10 คาบ · ขาด 1 คาบ", state: { label: "กำลังเรียน" } });
    expect(history({ projects: [project({ absent: 0, came: 0 })] })[0].state.label).toBe("รอเริ่มเรียน");
    expect(history({ projects: [project({ absent: 0, came: 10, finished: true })] })[0]).toMatchObject({ outcome: "เรียนแล้ว 10 จาก 10 คาบ", state: { label: "เรียนจบแล้ว" } });
  });

  it("tells a member when the classes start, and staff when the person signed up", () => {
    const [member] = history({ projects: [project({ signedUpAt: null })] });
    expect(member.signedUp).toMatch(/^เริ่มเรียน /);
    expect(member).toMatchObject({ at: "2026-11-15T03:00:00Z", link: { href: "#project-lessons" } });
    const [staff] = history({ projects: [project({ startsAt: null })], staff: true });
    expect(staff.signedUp).toMatch(/^สมัคร /);
    expect(staff).toMatchObject({ at: "2026-11-01T03:00:00Z", link: { href: "/admin/enroll/cohort-1", label: "ไปหน้าโครงการ" } });
  });

  it("keeps a cancelled application, without figures", () => {
    const [row] = history({ projects: [project({ absent: 0, cancelled: true, came: 0, cohortId: undefined })], staff: true });
    expect(row).toMatchObject({ link: null, outcome: null, state: { label: "ยกเลิก" } });
  });

  it("counts the classes of a course in one row", () => {
    const rows = history({
      bookings: [
        { bookedAt: "2026-12-10T03:00:00+00:00", course: "การพัตต์", date: "2026-12-12", status: "attended" },
        { bookedAt: "2026-12-01T03:00:00+00:00", course: "การพัตต์", date: "2026-12-05", status: "no_show" },
        { bookedAt: "2026-12-15T03:00:00+00:00", course: "การพัตต์", date: "2026-12-19", status: "cancelled" },
        { bookedAt: "2026-12-16T03:00:00+00:00", course: "การพัตต์", date: today, status: "booked" },
        { bookedAt: "2026-12-17T03:00:00+00:00", course: "ยกเลิกหมด", date: "2027-01-15", status: "late_cancelled" },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      at: "2026-12-01T03:00:00+00:00",
      link: { href: "/member/lessons#my-bookings" },
      outcome: "เรียนแล้ว 1 ครั้ง · ขาด 1 ครั้ง · จองไว้ 1 รอบ",
      state: { label: "กำลังเรียน" },
      title: "การพัตต์",
    });
  });

  it("does not call a course running because of a class nobody ticked", () => {
    const [row] = history({ bookings: [{ bookedAt: null, course: "การพัตต์", date: "2026-12-05", status: "booked" }] });
    expect(row).toMatchObject({ at: "2026-12-05", link: { href: "/member/lessons#history" }, outcome: null, state: { label: "ผ่านไปแล้ว" } });
  });

  it("shows what is used of a package", () => {
    expect(history({ packages: [pack()] })[0]).toMatchObject({ outcome: "ใช้แล้ว 4 จาก 10 ครั้ง", state: { label: "ใช้งานได้", tone: "success" } });
    expect(history({ packages: [pack({ credits_used: 10 })] })[0].state.label).toBe("ใช้ครบแล้ว");
    expect(history({ packages: [pack({ credits_used: 0, status: "pending_payment" })] })[0]).toMatchObject({ outcome: null, state: { label: "รอชำระเงิน" } });
    expect(history({ packages: [pack()], query: "?bypass=member" })[0].link?.href).toBe("/member/lessons?bypass=member#credits");
  });
});
