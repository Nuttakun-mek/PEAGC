import { describe, expect, it } from "vitest";

import * as XLSX from "xlsx";

import { hh69BookingRows, hh69ContentDisposition, hh69ExportFilename, hh69ExportHeader, hh69ExportPhone, hh69GroupHeader, hh69GroupRows } from "./admin-export";
import { HH69_XLSX_TYPE, hh69BookingsXlsx } from "./admin-xlsx";
import type { Hh69Booking, Hh69Round } from "./types";

const round: Hh69Round = {
  booked: 1,
  capacity: 6,
  coach: "โปรสมชาย",
  cohort_id: "c",
  ends_at: "2026-12-12T03:00:00Z",
  id: "r1",
  is_open: true,
  location: "สนามไดรฟ์",
  starts_at: "2026-12-12T01:00:00Z",
};

function booking(overrides: Partial<Hh69Booking>): Hh69Booking {
  return {
    anonymized_at: null,
    cancel_reason: null,
    cancelled_at: null,
    cancelled_by: null,
    cohort_id: "c",
    consented_at: "2026-12-01T01:59:58Z",
    created_at: "2026-12-01T02:00:00.123456+00:00",
    emp_id: "500123",
    first_name: "สมชาย",
    id: "b1",
    last_name: "ใจงาม",
    line_id: null,
    member_no: "A00012",
    nickname: "ชาย",
    phone: "0812345678",
    ref: "GC-000001",
    round_id: "r1",
    terms_version: 2,
    ...overrides,
  };
}

describe("hh69ExportPhone", () => {
  it("formats mobile and landline numbers", () => {
    expect(hh69ExportPhone("0812345678")).toBe("081-234-5678");
    expect(hh69ExportPhone("081 234 5678")).toBe("081-234-5678");
    expect(hh69ExportPhone("025905555")).toBe("02-590-5555");
  });

  it("keeps anything else as stored", () => {
    expect(hh69ExportPhone("-")).toBe("-");
    expect(hh69ExportPhone("12345")).toBe("12345");
    expect(hh69ExportPhone(null)).toBe("");
  });
});

describe("hh69BookingRows", () => {
  it("has Thai headers and rows in booking order with Bangkok times", () => {
    const later = booking({ created_at: "2026-12-01T02:00:01Z", id: "b2", ref: "GC-000002" });
    const rows = hh69BookingRows([round], [later, booking({})]);
    expect(rows.map((row) => row[1])).toEqual(["GC-000001", "GC-000002"]);
    const [first] = rows;
    expect(first[0]).toBe(1);
    expect(first[2]).toBe("2026-12-01 09:00:00.123");
    expect(first[3]).toBe("2026-12-12");
    expect(first[4]).toBe("08:00-10:00");
    expect(first[12]).toBe("081-234-5678");
    expect(first[14]).toBe("ยืนยันแล้ว");
    expect(hh69ExportHeader[0]).toBe("ลำดับการจอง");
    expect(hh69ExportHeader).toContain("เบอร์โทรศัพท์");
  });

  it("blanks personal data of anonymised rows and labels cancelled ones", () => {
    const [row] = hh69BookingRows(
      [round],
      [booking({ anonymized_at: "2027-01-10T00:00:00Z", cancel_reason: "ติดธุระ", cancelled_at: "2026-12-02T01:00:00Z", emp_id: "ANON-1", first_name: "-", phone: "-" })],
    );
    expect(row.slice(7, 14)).toEqual(["", "", "", "", "", "", ""]);
    expect(row[14]).toBe("ยกเลิกแล้ว (ลบข้อมูลส่วนบุคคลแล้ว)");
    expect(row[16]).toBe("ติดธุระ");
  });

  it("ends each row with the weekday, the number of sessions and every session date", () => {
    // 2026-12-12 is a Saturday; the 26th is a holiday, so the third session moves to 2 Jan.
    const schedule = { session_count: 3, skip_dates: ["2026-12-26"] };
    const [row] = hh69BookingRows([round], [booking({})], schedule);
    expect(hh69ExportHeader.slice(-3)).toEqual(["เรียนทุก", "จำนวนครั้ง", "วันที่เรียนทุกครั้ง"]);
    expect(row[3]).toBe("2026-12-12");
    expect(row.slice(-3)).toEqual(["วันเสาร์", 3, "2026-12-12, 2026-12-19, 2027-01-02"]);
    // Without the cohort's schedule: the default 10 weekly sessions.
    expect(hh69BookingRows([round], [booking({})])[0].slice(-2, -1)).toEqual([10]);
    expect(row).toHaveLength(hh69ExportHeader.length);
  });
});

describe("hh69GroupRows", () => {
  it("lists each group Monday first with seats, status and every session date", () => {
    const monday: Hh69Round = { ...round, booked: 6, capacity: 6, id: "r2", starts_at: "2026-12-14T10:00:00Z", ends_at: "2026-12-14T11:00:00Z" };
    const closed: Hh69Round = { ...round, id: "r3", is_open: false };
    const rows = hh69GroupRows([round, monday, closed], { session_count: 3, skip_dates: ["2026-12-26"] });
    expect(hh69GroupHeader).toHaveLength(rows[0].length);
    expect(rows[0]).toEqual(["วันจันทร์", "17:00-18:00", "2026-12-14", "2026-12-28", 3, "โปรสมชาย", "สนามไดรฟ์", 6, 6, 0, "เต็ม", "2026-12-14, 2026-12-21, 2026-12-28"]);
    expect(rows[1].slice(0, 5)).toEqual(["วันเสาร์", "08:00-10:00", "2026-12-12", "2027-01-02", 3]);
    expect(rows[1][10]).toBe("เปิดรับ");
    expect(rows[1][9]).toBe(5);
    expect(rows[2][10]).toBe("ปิดรับ");
  });
});

describe("hh69BookingsXlsx", () => {
  it("writes the two sheets with typed cells, text never as a formula", () => {
    const body = hh69BookingsXlsx("โครงการทดสอบ", [round], [booking({ emp_id: "000123", first_name: "=1+1", nickname: "@x", phone: "0812345678" })]);
    const book = XLSX.read(new Uint8Array(body), { type: "array" });
    expect(book.SheetNames).toEqual(["ผู้สมัคร", "กลุ่มเรียน"]);
    const people = book.Sheets["ผู้สมัคร"];
    expect(people.A1.v).toBe("ลำดับการจอง");
    expect(people.A2).toMatchObject({ t: "n", v: 1 });
    expect(people.H2).toMatchObject({ t: "s", v: "=1+1" });
    expect(people.H2.f).toBeUndefined();
    expect(people.K2).toMatchObject({ t: "s", v: "000123" });
    expect(people.M2).toMatchObject({ t: "s", v: "081-234-5678" });
    expect(people["!autofilter"]?.ref).toBe(`A1:${XLSX.utils.encode_col(hh69ExportHeader.length - 1)}2`);
    const groups = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["กลุ่มเรียน"]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ จำนวนครั้ง: 10, ที่นั่ง: 6, ว่าง: 5, สถานะ: "เปิดรับ", เรียนทุก: "วันเสาร์" });
    expect(HH69_XLSX_TYPE).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // Text as shared strings (t="s"), the way Excel itself saves it; never t="str" (a formula result).
    const xml = XLSX.read(new Uint8Array(body), { bookFiles: true, type: "array" }) as unknown as { files: Record<string, { content: Uint8Array }> };
    expect(Object.keys(xml.files)).toContain("xl/sharedStrings.xml");
  });
});

describe("export file name", () => {
  it("uses the cohort title and the Bangkok date", () => {
    // 2026-12-02 20:00 UTC is already 3 Dec in Bangkok.
    const names = hh69ExportFilename('โครงการ 1/2569: "ธันวา"', Date.parse("2026-12-02T20:00:00Z"));
    expect(names.utf8).toBe("โครงการ 1 2569 ธันวา-2026-12-03.xlsx");
    expect(names.ascii).toBe("enroll-2026-12-03.xlsx");
    expect(hh69ExportFilename("x", Date.parse("2026-12-02T20:00:00Z"), "csv").ascii).toBe("enroll-2026-12-03.csv");
    const header = hh69ContentDisposition(names);
    expect(header).toContain('filename="enroll-2026-12-03.xlsx"');
    expect(header).toContain("filename*=UTF-8''");
    expect(decodeURIComponent(header.split("UTF-8''")[1])).toBe(names.utf8);
  });
});
