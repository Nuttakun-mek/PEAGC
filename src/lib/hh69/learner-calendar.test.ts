import { describe, expect, it } from "vitest";

import { buildIcs } from "@/lib/ics";

import { type CalendarFeedItem, bangkokParts, calendarFeedEvents, calendarLinks, calendarTokenFromPath } from "./learner-calendar";

const token = "ab".repeat(32);
const project: CalendarFeedItem = {
  class_kind: "regular",
  class_no: 3,
  coach: "โปรทดสอบ",
  ends_at: "2026-12-24T03:00:00+00:00",
  extra: false,
  place: "สนามไดรฟ์, ช่อง 2",
  program: null,
  source: "project",
  starts_at: "2026-12-24T02:00:00+00:00",
  state: "confirmed",
  title: "โครงการกอล์ฟคนละครึ่ง",
  uid: "project-seat-1",
};

describe("bangkokParts", () => {
  it("reads an instant on Bangkok's clock, across midnight UTC", () => {
    expect(bangkokParts("2026-12-24T02:00:00+00:00")).toEqual({ date: "2026-12-24", time: "09:00" });
    expect(bangkokParts("2026-12-24T18:30:00Z")).toEqual({ date: "2026-12-25", time: "01:30" });
  });
});

describe("calendarTokenFromPath", () => {
  it("takes the token with or without .ics", () => {
    expect(calendarTokenFromPath(token)).toBe(token);
    expect(calendarTokenFromPath(`${token}.ics`)).toBe(token);
    expect(calendarTokenFromPath(`${token.toUpperCase()}.ics`)).toBe(token);
  });
  it("refuses anything else", () => {
    expect(calendarTokenFromPath("abc")).toBeNull();
    expect(calendarTokenFromPath(`${token}x`)).toBeNull();
    expect(calendarTokenFromPath("' or 1=1 --")).toBeNull();
  });
});

describe("calendarLinks", () => {
  it("gives the https feed, its webcal twin and Google's add page", () => {
    const links = calendarLinks("https://peagc.example/", token);
    expect(links.https).toBe(`https://peagc.example/api/calendar/feed/${token}.ics`);
    expect(links.webcal).toBe(`webcal://peagc.example/api/calendar/feed/${token}.ics`);
    expect(links.google).toBe(`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(links.webcal)}`);
  });
});

describe("calendarFeedEvents", () => {
  const origin = "https://peagc.example";
  it("writes a project class with Bangkok times, place and instructor", () => {
    const [event] = calendarFeedEvents([project], origin);
    expect(event).toMatchObject({
      date: "2026-12-24",
      endTime: "10:00",
      location: "สนามไดรฟ์, ช่อง 2",
      startTime: "09:00",
      status: "CONFIRMED",
      title: "เรียนกอล์ฟ: โครงการกอล์ฟคนละครึ่ง",
      uid: "project-seat-1",
      url: "https://peagc.example/member/lessons",
    });
    expect(event.description).toContain("ผู้สอน โปรทดสอบ");
  });

  it("marks cancelled and waiting entries, and names make-up and extra classes", () => {
    const events = calendarFeedEvents(
      [
        { ...project, state: "cancelled", uid: "a" },
        { ...project, class_kind: "makeup", uid: "b" },
        { ...project, class_kind: "makeup", extra: true, uid: "c" },
        { ...project, program: "คอร์สพื้นฐาน", source: "club", state: "tentative", title: "รอบเช้า", uid: "d" },
      ],
      origin,
    );
    expect(events.map((event) => [event.title, event.status])).toEqual([
      ["ยกเลิก: เรียนกอล์ฟ: โครงการกอล์ฟคนละครึ่ง", "CANCELLED"],
      ["เรียนกอล์ฟ: โครงการกอล์ฟคนละครึ่ง (คาบชดเชย)", "CONFIRMED"],
      ["เรียนกอล์ฟ: โครงการกอล์ฟคนละครึ่ง (คาบพิเศษ)", "CONFIRMED"],
      ["คิวสำรอง: เรียนกอล์ฟ: คอร์สพื้นฐาน", "TENTATIVE"],
    ]);
    expect(events[3].description).toContain("รอบ รอบเช้า");
  });

  it("skips entries without a usable time", () => {
    expect(calendarFeedEvents([{ ...project, starts_at: "not a date" }], origin)).toEqual([]);
  });

  it("builds a feed calendars can subscribe to: stable UIDs, STATUS, refresh hint", () => {
    const ics = buildIcs(calendarFeedEvents([project, { ...project, state: "cancelled", uid: "project-seat-2" }], origin), {
      calendarName: "คาบเรียนกอล์ฟ",
      now: new Date("2026-12-22T00:00:00Z"),
      refreshMinutes: 60,
    });
    expect(ics).toContain("UID:project-seat-1@peagc");
    expect(ics).toContain("UID:project-seat-2@peagc");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("DTSTART;TZID=Asia/Bangkok:20261224T090000");
    expect(ics).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT60M");
    expect(ics).toContain("LOCATION:สนามไดรฟ์\\, ช่อง 2");
  });
});
