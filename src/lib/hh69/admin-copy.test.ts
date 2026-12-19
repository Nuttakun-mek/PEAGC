import { describe, expect, it } from "vitest";

import { HH69_SLUG_MAX, hh69AdminStatusText, hh69AdminStatusTone, hh69CopySuggestion, hh69SlugProblem } from "./admin";

describe("hh69CopySuggestion", () => {
  const project = { slug: "half-half-70", title: "โครงการกอล์ฟคนละครึ่ง ปี 2570" };

  it("names a test copy and a plain copy", () => {
    expect(hh69CopySuggestion(project, ["half-half-70"], "test")).toEqual({ slug: "half-half-70-test", title: "โครงการกอล์ฟคนละครึ่ง ปี 2570 (ทดสอบ)" });
    expect(hh69CopySuggestion(project, ["half-half-70"], "copy")).toEqual({ slug: "half-half-70-copy", title: "โครงการกอล์ฟคนละครึ่ง ปี 2570 (สำเนา)" });
  });

  it("numbers the link name until it is free", () => {
    expect(hh69CopySuggestion(project, ["half-half-70", "half-half-70-test", "half-half-70-test-2"], "test").slug).toBe("half-half-70-test-3");
  });

  it("does not pile up suffixes on a copy of a copy", () => {
    const copy = { slug: "half-half-70-test-2", title: "โครงการกอล์ฟคนละครึ่ง ปี 2570 (ทดสอบ)" };
    expect(hh69CopySuggestion(copy, [project.slug, "half-half-70-test", copy.slug], "test")).toEqual({
      slug: "half-half-70-test-3",
      title: "โครงการกอล์ฟคนละครึ่ง ปี 2570 (ทดสอบ)",
    });
    expect(hh69CopySuggestion(copy, [project.slug, copy.slug], "copy").title).toBe("โครงการกอล์ฟคนละครึ่ง ปี 2570 (สำเนา)");
  });

  it("works for a live project whose own link ends in -test", () => {
    // Production's first project is half-half-test: its test copy must not take its link.
    expect(hh69CopySuggestion({ slug: "half-half-test", title: "ปี test" }, ["half-half-test"], "test").slug).toBe("half-half-test-2");
  });

  it("keeps a long link name valid", () => {
    const long = { slug: `a${"-bcdefghij".repeat(5)}x`.slice(0, HH69_SLUG_MAX), title: "x".repeat(200) };
    const { slug, title } = hh69CopySuggestion(long, [long.slug], "test");
    expect(hh69SlugProblem(slug)).toBeNull();
    expect(slug.endsWith("-test")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(200);
    expect(title.endsWith(" (ทดสอบ)")).toBe(true);
  });
});

describe("copy and test-project statuses", () => {
  it("reads as success with a count for a deleted test project", () => {
    expect(hh69AdminStatusText("cohort-deleted-test:3")).toBe("ลบโครงการทดสอบแล้ว พร้อมการสมัครทดสอบ 3 รายการ");
    expect(hh69AdminStatusTone("cohort-deleted-test:3")).toBe("success");
    expect(hh69AdminStatusTone("cohort-duplicated-test")).toBe("success");
    expect(hh69AdminStatusTone("cohort-duplicated")).toBe("success");
    expect(hh69AdminStatusTone("cohort-duplicate-failed")).toBe("error");
  });
});
