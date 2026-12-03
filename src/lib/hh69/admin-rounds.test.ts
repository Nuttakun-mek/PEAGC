import { describe, expect, it } from "vitest";

import {
  hh69AdminHref,
  hh69AdminRoundLabel,
  hh69AdminStatusText,
  hh69AdminStatusTone,
  hh69CapacityMessage,
  hh69CapacityStatus,
  hh69NormalizeSlug,
  hh69NormalizeTerms,
  hh69ParseTerms,
  hh69PublicUrl,
  hh69SafeReturnTo,
  hh69ScheduleLabel,
  hh69SchemaMissing,
  hh69SlugProblem,
  hh69WithStatus,
} from "./admin";

describe("class groups in the admin", () => {
  const round = { ends_at: "2027-01-04T17:30:00+07:00", starts_at: "2027-01-04T16:30:00+07:00" };

  it("names a group by weekday, time and first session", () => {
    expect(hh69AdminRoundLabel(round)).toBe("ทุกวันจันทร์ 16:30–17:30 น. (เริ่ม 4 ม.ค. 70)");
    expect(hh69ScheduleLabel({ session_count: 10, skip_dates: ["2027-04-13"] })).toBe("เรียน 10 ครั้ง สัปดาห์ละครั้ง · งดเรียน 1 วัน");
    expect(hh69ScheduleLabel({ session_count: 10, skip_dates: [] })).toBe("เรียน 10 ครั้ง สัปดาห์ละครั้ง");
  });

  it("speaks of groups, not rounds", () => {
    expect(hh69AdminStatusText("round-created")).toBe("เพิ่มกลุ่มเรียนแล้ว");
    expect(hh69AdminStatusText("round-has-bookings")).toContain("ลบกลุ่มนี้ไม่ได้");
    expect(hh69AdminStatusText("cohort-sessions-invalid")).toBe("จำนวนครั้งที่เรียนต้องเป็น 1–52 ครั้ง");
    expect(hh69AdminStatusText("forbidden")).not.toContain("half-half-69");
  });

  it("treats a missing column as a migration that has not run", () => {
    expect(hh69SchemaMissing({ code: "42703" })).toBe(true);
    expect(hh69SchemaMissing({ code: "PGRST204" })).toBe(true);
    expect(hh69SchemaMissing({ code: "23505" })).toBe(false);
  });
});

describe("link names (slug)", () => {
  it("turns what staff type into a link name", () => {
    expect(hh69NormalizeSlug("  Half Half 70 ")).toBe("half-half-70");
    expect(hh69NormalizeSlug("golf__2570--a")).toBe("golf-2570-a");
    expect(hh69NormalizeSlug("-x-")).toBe("x");
  });

  it("accepts a–z, 0–9 and single hyphens, 3–60 long", () => {
    expect(hh69SlugProblem("half-half-70")).toBeNull();
    expect(hh69SlugProblem("")).toBe("cohort-slug-missing");
    expect(hh69SlugProblem("ab")).toBe("cohort-slug-invalid");
    expect(hh69SlugProblem("รุ่น-70")).toBe("cohort-slug-invalid");
    expect(hh69SlugProblem("a".repeat(61))).toBe("cohort-slug-invalid");
    expect(hh69AdminStatusText("cohort-slug-taken")).toContain("มีรุ่นอื่นใช้แล้ว");
  });

  it("builds the public link from the link name", () => {
    expect(hh69PublicUrl("https://peagc.vercel.app/", "half-half-70")).toBe("https://peagc.vercel.app/enroll/half-half-70");
  });
});

describe("capacity below the seats taken", () => {
  it("has the Thai message", () => {
    expect(hh69CapacityMessage(5)).toBe("มีผู้สมัครแล้ว 5 คน ตั้งต่ำกว่านี้ไม่ได้");
  });

  it("is a status only when the new capacity is lower", () => {
    expect(hh69CapacityStatus(4, 5)).toBe("capacity-below:5");
    expect(hh69CapacityStatus(5, 5)).toBeNull();
    expect(hh69CapacityStatus(10, 0)).toBeNull();
  });

  it("maps the status key to the banner text as an error", () => {
    expect(hh69AdminStatusText("capacity-below:5")).toBe("มีผู้สมัครแล้ว 5 คน ตั้งต่ำกว่านี้ไม่ได้");
    expect(hh69AdminStatusTone("capacity-below:5")).toBe("error");
    expect(hh69AdminStatusTone("round-closed")).toBe("success");
    expect(hh69AdminStatusText("unknown-key")).toBeNull();
  });
});

describe("admin links", () => {
  it("keeps tab, cohort and bypass", () => {
    expect(hh69AdminHref({ bypass: true, cohort: "abc", tab: "rounds" })).toBe("/admin/enroll?tab=rounds&c=abc&bypass=admin");
    expect(hh69AdminHref({ tab: "overview" })).toBe("/admin/enroll");
  });

  it("only returns inside the admin page and replaces the status", () => {
    expect(hh69SafeReturnTo("https://evil.example/admin/enroll")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll-evil")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll?tab=rounds&c=1")).toBe("/admin/enroll?tab=rounds&c=1");
    expect(hh69WithStatus("/admin/enroll?tab=rounds&status=old#round-1", "round-saved")).toBe("/admin/enroll?tab=rounds&status=round-saved#round-1");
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
