import { describe, expect, it } from "vitest";

import { toCsv } from "@/lib/csv";

import { type Hh69ReportSession, hh69AttendanceReport, hh69ClassesReport, hh69ReportFilename, hh69SeatWord } from "./attendance-report";
import type { Hh69Booking, Hh69Round } from "./types";

// Monday 17:00–18:00 Bangkok (10:00 UTC), and Thursday 18:00–19:00 Bangkok.
const monday: Hh69Round = { booked: 2, capacity: 4, coach: "โปรเอ", cohort_id: "c", ends_at: "2027-01-04T11:00:00Z", id: "rA", is_open: true, location: "สนามไดรฟ์", starts_at: "2027-01-04T10:00:00Z", weekdays: [1] };
const thursday: Hh69Round = { booked: 1, capacity: 4, coach: "โปรบี", cohort_id: "c", ends_at: "2027-01-07T12:00:00Z", id: "rB", is_open: true, location: "สนามบี", starts_at: "2027-01-07T11:00:00Z", weekdays: [4] };

function learner(id: string, round: string, first: string, extra: Partial<Hh69Booking> = {}): Hh69Booking {
  return {
    anonymized_at: null,
    cancel_reason: null,
    cancelled_at: null,
    cancelled_by: null,
    cohort_id: "c",
    consented_at: "2026-12-01T00:00:00Z",
    created_at: "2026-12-01T00:00:00Z",
    emp_id: `E-${id}`,
    first_name: first,
    id,
    last_name: "ทดสอบ",
    line_id: null,
    member_no: null,
    nickname: null,
    phone: "0812345678",
    ref: id,
    round_id: round,
    terms_version: 1,
    ...extra,
  };
}

function session(id: string, round: string | null, index: number | null, startsAt: string, seats: Hh69ReportSession["seats"], extra: Partial<Hh69ReportSession> = {}): Hh69ReportSession {
  return {
    cancel_reason: null,
    coach_name: null,
    ends_at: new Date(Date.parse(startsAt) + 3_600_000).toISOString(),
    id,
    is_extra: false,
    kind: round ? "regular" : "makeup",
    location: null,
    round_id: round,
    seats,
    session_index: index,
    starts_at: startsAt,
    status: "scheduled",
    ...extra,
  };
}

const seat = (booking: string, status: Hh69ReportSession["seats"][number]["status"], makeup = false) => ({ booking_id: booking, makeup_granted_at: makeup ? "2027-01-05T00:00:00Z" : null, status });

// Now: between the 2nd and 3rd Monday class.
const now = Date.parse("2027-01-15T00:00:00Z");
const sessions: Hh69ReportSession[] = [
  session("a1", "rA", 1, "2027-01-04T10:00:00Z", [seat("ann", "attended"), seat("bee", "late")]),
  session("a2", "rA", 2, "2027-01-11T10:00:00Z", [seat("ann", "absent", true), seat("bee", "cancelled")]),
  session("a3", "rA", 3, "2027-01-18T10:00:00Z", [seat("ann", "booked"), seat("bee", "cancelled")]),
  // bee moved her 3rd class to Thursday's 3rd
  session("b3", "rB", 3, "2027-01-21T11:00:00Z", [seat("bee", "booked"), seat("cat", "booked")]),
  session("b1", "rB", 1, "2027-01-07T11:00:00Z", [seat("cat", "booked")]),
  // a make-up for ann's absence, and a class given on top
  session("m1", null, null, "2027-01-13T10:00:00Z", [seat("ann", "attended")]),
  session("x1", null, null, "2027-01-14T10:00:00Z", [seat("bee", "attended")], { coach_name: "โปรพิเศษ", is_extra: true, location: "สนามซี" }),
  session("a4", "rA", 4, "2027-01-25T10:00:00Z", [], { cancel_reason: "ฝนตก", status: "cancelled" }),
];

describe("รายคน", () => {
  const report = hh69AttendanceReport({
    bookings: [
      learner("cat", "rB", "แคท", { nickname: "-" }),
      learner("bee", "rA", "บี", { nickname: "บีบี" }),
      learner("ann", "rA", "แอน"),
      learner("gone", "rA", "ยกเลิกแล้ว", { cancelled_at: "2026-12-02T00:00:00Z" }),
      learner("anon", "rA", "", { anonymized_at: "2026-12-03T00:00:00Z" }),
    ],
    credits: new Map([
      ["ann", { makeup_granted: 1, remaining: 1 }],
      ["bee", { makeup_granted: 0, remaining: 0 }],
    ]),
    memberCodes: new Map([["ann", "PEAGC-0101"]]),
    nowMs: now,
    rounds: [thursday, monday],
    sessionCount: 4,
    sessions,
  });

  it("has a column per class of the course, the make-up and extra columns after, then the totals", () => {
    expect(report.header).toEqual([
      "กลุ่ม", "ชื่อ-นามสกุล", "ชื่อเล่น", "รหัสพนักงาน", "หมายเลขสมาชิก", "โทร",
      "ครั้งที่ 1", "ครั้งที่ 2", "ครั้งที่ 3", "ครั้งที่ 4",
      "คาบชดเชย/เพิ่ม 1",
      "มา", "สาย", "ขาด", "คืนสิทธิ์", "เหลือ",
    ]);
  });

  it("active learners only, Monday's group first, then by name", () => {
    expect(report.rows.map((row) => row[1])).toEqual(["บี ทดสอบ", "แอน ทดสอบ", "แคท ทดสอบ"]);
    expect(report.rows.every((row) => row.length === report.header.length)).toBe(true);
  });

  it("each class in words; a class moved to another group counts in its place", () => {
    const [bee, ann, cat] = report.rows;
    expect(ann.slice(0, 6)).toEqual(["ทุกวันจันทร์ 17:00–18:00 น. (เริ่ม 4 ม.ค. 70) · โปรเอ", "แอน ทดสอบ", "", "E-ann", "PEAGC-0101", "081-234-5678"]);
    expect(ann.slice(6, 11)).toEqual(["มา", "ขาด (คืนสิทธิ์)", "ยังไม่ถึง", "", "คาบชดเชย 2027-01-13 17:00: มา"]);
    expect(ann.slice(11)).toEqual([2, 0, 1, 1, 1]);
    expect(bee[2]).toBe("บีบี");
    expect(bee.slice(6, 11)).toEqual(["สาย", "ยกเลิก", "ยังไม่ถึง", "", "คาบเพิ่ม 2027-01-14 17:00: มา"]);
    expect(bee.slice(11)).toEqual([1, 1, 0, 0, 0]);
    // no nickname shown for "-"; past class not marked yet; no credit row → blank remaining
    expect(cat[2]).toBe("");
    expect(cat.slice(6, 11)).toEqual(["รอเช็กชื่อ", "", "ยังไม่ถึง", "", ""]);
    expect(cat.slice(11)).toEqual([0, 0, 0, 0, ""]);
  });

  it("makes a CSV Excel reads as Thai", () => {
    const text = toCsv(report.header, report.rows);
    expect(text.startsWith("\uFEFFกลุ่ม,ชื่อ-นามสกุล")).toBe(true);
    expect(text.split("\r\n")).toHaveLength(4);
  });

  it("no classes yet: still one column per class of the course", () => {
    const empty = hh69AttendanceReport({ bookings: [learner("ann", "rA", "แอน")], credits: new Map(), memberCodes: new Map(), nowMs: now, rounds: [monday], sessionCount: 3, sessions: [] });
    expect(empty.header.filter((cell) => cell.startsWith("ครั้งที่"))).toHaveLength(3);
    expect(empty.rows[0].slice(6, 9)).toEqual(["", "", ""]);
  });
});

describe("รายคาบ", () => {
  const report = hh69ClassesReport({ nowMs: now, rounds: [monday, thursday], sessions });

  it("one row per class by time with its numbers", () => {
    expect(report.header).toEqual(["วันที่", "เวลา", "กลุ่ม", "คาบ", "ผู้สอน", "สถานที่", "สถานะ", "เหตุผลที่ยกเลิก", "จอง", "มา", "สาย", "ขาด"]);
    expect(report.rows.map((row) => row[0])).toEqual(["2027-01-04", "2027-01-07", "2027-01-11", "2027-01-13", "2027-01-14", "2027-01-18", "2027-01-21", "2027-01-25"]);
    expect(report.rows[0]).toEqual(["2027-01-04", "17:00-18:00", "ทุกวันจันทร์ 17:00–18:00 น. (เริ่ม 4 ม.ค. 70)", "ครั้งที่ 1", "โปรเอ", "สนามไดรฟ์", "สอนแล้ว", "", 2, 1, 1, 0]);
    expect(report.rows[2].slice(8)).toEqual([1, 0, 0, 1]);
    expect(report.rows[4].slice(3, 7)).toEqual(["คาบเพิ่ม", "โปรพิเศษ", "สนามซี", "สอนแล้ว"]);
    expect(report.rows[6].slice(6, 9)).toEqual(["ยังไม่ถึง", "", 2]);
    expect(report.rows[7].slice(6, 9)).toEqual(["ยกเลิก", "ฝนตก", 0]);
  });
});

describe("file names and words", () => {
  it("the project's link name, which file, and the Bangkok date", () => {
    // 23:30 UTC on the 22nd is the 23rd in Bangkok
    expect(hh69ReportFilename("half-half-69", "attendance", Date.parse("2026-12-22T23:30:00Z"))).toBe("half-half-69-attendance-2026-12-23.csv");
    expect(hh69ReportFilename("ไทย", "classes", Date.parse("2026-12-22T00:00:00Z"))).toBe("project-classes-2026-12-22.csv");
  });

  it("a booked seat is ยังไม่ถึง before the class and รอเช็กชื่อ after it started", () => {
    expect(hh69SeatWord({ makeup_granted_at: null, status: "booked" }, "2027-01-20T00:00:00Z", now)).toBe("ยังไม่ถึง");
    expect(hh69SeatWord({ makeup_granted_at: null, status: "booked" }, "2027-01-10T00:00:00Z", now)).toBe("รอเช็กชื่อ");
  });
});
