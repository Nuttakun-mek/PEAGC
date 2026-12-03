import { describe, expect, it } from "vitest";

import {
  hh69AdminHref,
  hh69AdminStatusText,
  hh69AdminStatusTone,
  hh69CapacityMessage,
  hh69CapacityStatus,
  hh69DuplicateRound,
  hh69NormalizeTerms,
  hh69ParseTerms,
  hh69ParseTimeRanges,
  hh69SafeReturnTo,
  hh69WithStatus,
} from "./admin";

describe("ทำซ้ำ +7 วัน", () => {
  const round = {
    capacity: 8,
    coach: "โปรวิภา",
    cohort_id: "cohort-1",
    ends_at: "2026-12-26T10:00:00+07:00",
    is_open: false,
    location: "สนามไดรฟ์",
    starts_at: "2026-12-26T08:00:00+07:00",
  };

  it("copies coach, place and seats a week later, open again", () => {
    expect(hh69DuplicateRound(round)).toEqual({
      capacity: 8,
      coach: "โปรวิภา",
      cohort_id: "cohort-1",
      ends_at: "2027-01-02T10:00:00+07:00",
      is_open: true,
      location: "สนามไดรฟ์",
      starts_at: "2027-01-02T08:00:00+07:00",
    });
  });

  it("never carries the seat counter or the id", () => {
    const copy = hh69DuplicateRound({ ...round, booked: 5, id: "r1" } as typeof round) as Record<string, unknown>;
    expect(copy).not.toHaveProperty("booked");
    expect(copy).not.toHaveProperty("id");
  });

  it("works from UTC timestamps returned by the database", () => {
    expect(hh69DuplicateRound({ ...round, ends_at: "2026-12-12T03:00:00+00:00", starts_at: "2026-12-12T01:00:00+00:00" })?.starts_at).toBe(
      "2026-12-19T08:00:00+07:00",
    );
  });
});

describe("capacity below the seats taken", () => {
  it("has the Thai message", () => {
    expect(hh69CapacityMessage(5)).toBe("มีผู้จองแล้ว 5 คน ตั้งต่ำกว่านี้ไม่ได้");
  });

  it("is a status only when the new capacity is lower", () => {
    expect(hh69CapacityStatus(4, 5)).toBe("capacity-below:5");
    expect(hh69CapacityStatus(5, 5)).toBeNull();
    expect(hh69CapacityStatus(10, 0)).toBeNull();
  });

  it("maps the status key to the banner text as an error", () => {
    expect(hh69AdminStatusText("capacity-below:5")).toBe("มีผู้จองแล้ว 5 คน ตั้งต่ำกว่านี้ไม่ได้");
    expect(hh69AdminStatusTone("capacity-below:5")).toBe("error");
    expect(hh69AdminStatusText("round-has-bookings")).toContain("ลบรอบนี้ไม่ได้");
    expect(hh69AdminStatusTone("round-closed")).toBe("success");
    expect(hh69AdminStatusText("rounds-created:4")).toBe("เพิ่มแล้ว 4 รอบ");
    expect(hh69AdminStatusText("unknown-key")).toBeNull();
  });
});

describe("bulk add time ranges", () => {
  it("reads one range per line or comma", () => {
    expect(hh69ParseTimeRanges("08:00-10:00\n10.00–12.00, 13:00 ถึง 14:30")).toEqual({
      ranges: [
        { end: "10:00", start: "08:00" },
        { end: "12:00", start: "10:00" },
        { end: "14:30", start: "13:00" },
      ],
    });
  });

  it("rejects bad ranges", () => {
    expect(hh69ParseTimeRanges("10:00-08:00")).toEqual({ error: "10:00-08:00" });
    expect(hh69ParseTimeRanges("8 โมง")).toEqual({ error: "8 โมง" });
    expect(hh69ParseTimeRanges(" ")).toEqual({ error: "empty" });
  });
});

describe("admin links", () => {
  it("keeps tab, cohort and bypass", () => {
    expect(hh69AdminHref({ bypass: true, cohort: "abc", tab: "rounds" })).toBe("/admin/half-half-69?tab=rounds&c=abc&bypass=admin");
    expect(hh69AdminHref({ tab: "overview" })).toBe("/admin/half-half-69");
  });

  it("only returns inside the admin page and replaces the status", () => {
    expect(hh69SafeReturnTo("https://evil.example/admin/half-half-69")).toBe("/admin/half-half-69");
    expect(hh69SafeReturnTo("/admin/half-half-69-evil")).toBe("/admin/half-half-69");
    expect(hh69SafeReturnTo("/admin/half-half-69?tab=rounds&c=1")).toBe("/admin/half-half-69?tab=rounds&c=1");
    expect(hh69WithStatus("/admin/half-half-69?tab=rounds&status=old#round-1", "round-saved")).toBe(
      "/admin/half-half-69?tab=rounds&status=round-saved#round-1",
    );
  });
});

describe("terms", () => {
  it("does not treat CRLF from a textarea as a change", () => {
    expect(hh69NormalizeTerms("ข้อ 1\r\nข้อ 2  \r\n")).toBe(hh69NormalizeTerms("ข้อ 1\nข้อ 2"));
  });

  it("parses headings, lists and paragraphs for the preview", () => {
    expect(hh69ParseTerms("# หัวข้อ\n1. หนึ่ง\n2. สอง\n\nย่อหน้า\nต่อ\n- ก")).toEqual([
      { kind: "heading", level: 2, text: "หัวข้อ" },
      { items: ["หนึ่ง", "สอง"], kind: "list", ordered: true },
      { kind: "paragraph", text: "ย่อหน้า\nต่อ" },
      { items: ["ก"], kind: "list", ordered: false },
    ]);
  });
});
