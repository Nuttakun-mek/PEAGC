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
  hh69ProjectTotals,
  hh69PublicUrl,
  hh69SafeReturnTo,
  hh69ScheduleLabel,
  hh69SchemaMissing,
  hh69SlugProblem,
  hh69WithStatus,
  hh69AdminTabOf,
  hh69AdminTabs,
  parseHh69AdminTab,
} from "./admin";

describe("class groups in the admin", () => {
  const round = { ends_at: "2027-01-04T17:30:00+07:00", starts_at: "2027-01-04T16:30:00+07:00" };

  it("names a group by weekday, time and first session", () => {
    expect(hh69AdminRoundLabel(round)).toBe("ทุกวันจันทร์ 16:30–17:30 น. (เริ่ม 4 ม.ค. 70)");
    expect(hh69AdminRoundLabel({ ...round, weekdays: [1, 4] })).toBe("ทุกวันจันทร์และวันพฤหัสบดี 16:30–17:30 น. (เริ่ม 4 ม.ค. 70)");
    // How often is each group's own; the project line says only the number of sessions.
    expect(hh69ScheduleLabel({ session_count: 10, skip_dates: ["2027-04-13"] })).toBe("เรียน 10 ครั้ง · งดเรียน 1 วัน");
    expect(hh69ScheduleLabel({ session_count: 10, skip_dates: [] })).toBe("เรียน 10 ครั้ง");
  });

  it("speaks of groups, not rounds", () => {
    expect(hh69AdminStatusText("round-created")).toContain("เพิ่มกลุ่มเรียนแล้ว");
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
    expect(hh69AdminStatusText("cohort-slug-taken")).toContain("มีโครงการอื่นใช้แล้ว");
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
  const id = "6a1f0c2e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

  it("opens the project list, the new-project page or one project with its tab", () => {
    expect(hh69AdminHref()).toBe("/admin/enroll");
    expect(hh69AdminHref({ bypass: true, status: "cohort-deleted" })).toBe("/admin/enroll?bypass=admin&status=cohort-deleted");
    expect(hh69AdminHref({ bypass: true, newCohort: true })).toBe("/admin/enroll/new?bypass=admin");
    expect(hh69AdminHref({ bypass: true, cohort: id, tab: "rounds" })).toBe(`/admin/enroll/${id}?tab=rounds&bypass=admin`);
    expect(hh69AdminHref({ cohort: id, tab: "overview" })).toBe(`/admin/enroll/${id}`);
    expect(hh69AdminHref({ cohort: id, q: "สม", tab: "bookings" })).toBe(`/admin/enroll/${id}?tab=bookings&q=${encodeURIComponent("สม")}`);
    // A tab means nothing on the list.
    expect(hh69AdminHref({ tab: "rounds" })).toBe("/admin/enroll");
  });

  it("reads tabs, with the old รุ่น tab as the project settings", () => {
    expect(parseHh69AdminTab("bookings")).toBe("bookings");
    expect(parseHh69AdminTab("cohort")).toBe("settings");
    expect(parseHh69AdminTab("nope")).toBe("overview");
    expect(parseHh69AdminTab(undefined)).toBe("overview");
  });

  it("keeps the old tab links of the eight-tab page", () => {
    // ข้อมูลส่วนบุคคล is a section of ตั้งค่า now; the rest are views under the four tabs.
    expect(parseHh69AdminTab("pdpa")).toBe("settings");
    expect(parseHh69AdminTab("people")).toBe("rounds");
    for (const view of ["rounds", "bookings", "waits", "credits", "sessions", "settings"] as const) expect(parseHh69AdminTab(view)).toBe(view);
    expect(hh69AdminTabOf("waits").key).toBe("people");
    expect(hh69AdminTabOf("credits").key).toBe("overview");
    expect(hh69AdminTabOf("settings").key).toBe("settings");
    expect(hh69AdminTabs).toHaveLength(4);
  });

  it("only returns to the list, /new or a project page, and replaces the status", () => {
    expect(hh69SafeReturnTo("https://evil.example/admin/enroll")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll-evil")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll//evil.example")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll/\\evil.example")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll/a/b")).toBe("/admin/enroll");
    expect(hh69SafeReturnTo(null)).toBe("/admin/enroll");
    expect(hh69SafeReturnTo("/admin/enroll?status=x")).toBe("/admin/enroll?status=x");
    expect(hh69SafeReturnTo("/admin/enroll/new")).toBe("/admin/enroll/new");
    expect(hh69SafeReturnTo(`/admin/enroll/${id}?tab=rounds#round-1`)).toBe(`/admin/enroll/${id}?tab=rounds#round-1`);
    expect(hh69WithStatus(`/admin/enroll/${id}?tab=rounds&status=old#round-1`, "round-saved")).toBe(`/admin/enroll/${id}?tab=rounds&status=round-saved#round-1`);
  });
});

describe("project totals", () => {
  it("sums groups and seats per project", () => {
    const totals = hh69ProjectTotals([
      { booked: 3, capacity: 6, cohort_id: "a", is_open: true },
      { booked: 6, capacity: 6, cohort_id: "a", is_open: false },
      { booked: 0, capacity: 8, cohort_id: "b", is_open: true },
    ]);
    expect(totals.get("a")).toEqual({ booked: 9, capacity: 12, openRounds: 1, rounds: 2 });
    expect(totals.get("b")).toEqual({ booked: 0, capacity: 8, openRounds: 1, rounds: 1 });
    expect(totals.get("c")).toBeUndefined();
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
