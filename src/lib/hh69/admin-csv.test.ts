import { describe, expect, it } from "vitest";

import {
  HH69_CSV_BOM,
  hh69BookingCsvRows,
  hh69BookingsCsv,
  hh69ContentDisposition,
  hh69Csv,
  hh69CsvCell,
  hh69CsvFilename,
  hh69CsvHeader,
  hh69CsvPhone,
} from "./admin-csv";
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

describe("hh69CsvCell", () => {
  it("prefixes formula starters with an apostrophe", () => {
    expect(hh69CsvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(hh69CsvCell("+66812345678")).toBe("'+66812345678");
    expect(hh69CsvCell("-5")).toBe("'-5");
    expect(hh69CsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(hh69CsvCell("\tcmd")).toBe("'\tcmd");
  });

  it("quotes commas, quotes and line breaks (RFC 4180)", () => {
    expect(hh69CsvCell("a,b")).toBe('"a,b"');
    expect(hh69CsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(hh69CsvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("leaves plain Thai text, numbers and empty values alone", () => {
    expect(hh69CsvCell("สมชาย")).toBe("สมชาย");
    expect(hh69CsvCell(12)).toBe("12");
    expect(hh69CsvCell(null)).toBe("");
    expect(hh69CsvCell(undefined)).toBe("");
  });
});

describe("hh69Csv", () => {
  it("starts with the UTF-8 BOM and uses CRLF", () => {
    const body = hh69Csv(["ชื่อ", "โทร"], [["สมชาย", "081-234-5678"]]);
    expect(body.startsWith(HH69_CSV_BOM)).toBe(true);
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body).toBe(`${HH69_CSV_BOM}ชื่อ,โทร\r\nสมชาย,081-234-5678\r\n`);
  });
});

describe("hh69CsvPhone", () => {
  it("formats mobile and landline numbers", () => {
    expect(hh69CsvPhone("0812345678")).toBe("081-234-5678");
    expect(hh69CsvPhone("081 234 5678")).toBe("081-234-5678");
    expect(hh69CsvPhone("025905555")).toBe("02-590-5555");
  });

  it("keeps anything else as stored", () => {
    expect(hh69CsvPhone("-")).toBe("-");
    expect(hh69CsvPhone("12345")).toBe("12345");
    expect(hh69CsvPhone(null)).toBe("");
  });
});

describe("hh69BookingsCsv", () => {
  it("has Thai headers and rows in booking order with Bangkok times", () => {
    const later = booking({ created_at: "2026-12-01T02:00:01Z", id: "b2", ref: "GC-000002" });
    const rows = hh69BookingCsvRows([round], [later, booking({})]);
    expect(rows.map((row) => row[1])).toEqual(["GC-000001", "GC-000002"]);
    const [first] = rows;
    expect(first[0]).toBe(1);
    expect(first[2]).toBe("2026-12-01 09:00:00.123");
    expect(first[3]).toBe("2026-12-12");
    expect(first[4]).toBe("08:00-10:00");
    expect(first[12]).toBe("081-234-5678");
    expect(first[14]).toBe("ยืนยันแล้ว");
    expect(hh69CsvHeader[0]).toBe("ลำดับการจอง");
    expect(hh69CsvHeader).toContain("เบอร์โทรศัพท์");
  });

  it("blanks personal data of anonymised rows and labels cancelled ones", () => {
    const [row] = hh69BookingCsvRows(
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
    const [row] = hh69BookingCsvRows([round], [booking({})], schedule);
    expect(hh69CsvHeader.slice(-3)).toEqual(["เรียนทุก", "จำนวนครั้ง", "วันที่เรียนทุกครั้ง"]);
    expect(row[3]).toBe("2026-12-12");
    expect(row.slice(-3)).toEqual(["วันเสาร์", 3, "2026-12-12, 2026-12-19, 2027-01-02"]);
    // Without the cohort's schedule: the default 10 weekly sessions.
    expect(hh69BookingCsvRows([round], [booking({})])[0].slice(-2, -1)).toEqual([10]);
    expect(row).toHaveLength(hh69CsvHeader.length);
  });

  it("neutralises a formula typed as a name", () => {
    const body = hh69BookingsCsv([round], [booking({ first_name: "=1+1", nickname: "@x" })]);
    expect(body).toContain(",'=1+1,");
    expect(body).toContain(",'@x,");
  });
});

describe("export file name", () => {
  it("uses the cohort title and the Bangkok date", () => {
    // 2026-12-02 20:00 UTC is already 3 Dec in Bangkok.
    const names = hh69CsvFilename('รุ่นที่ 1/2569: "ธันวา"', Date.parse("2026-12-02T20:00:00Z"));
    expect(names.utf8).toBe("รุ่นที่ 1 2569 ธันวา-2026-12-03.csv");
    expect(names.ascii).toBe("enroll-2026-12-03.csv");
    const header = hh69ContentDisposition(names);
    expect(header).toContain('filename="enroll-2026-12-03.csv"');
    expect(header).toContain("filename*=UTF-8''");
    expect(decodeURIComponent(header.split("UTF-8''")[1])).toBe(names.utf8);
  });
});
