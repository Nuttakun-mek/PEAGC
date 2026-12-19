import { describe, expect, it } from "vitest";

import { readApplicantName, splitFullName } from "./applicant-name";

function form(entries: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe("readApplicantName", () => {
  it("joins first and last name into the full name", () => {
    expect(readApplicantName(form({ firstName: " สมชาย ", lastName: "ใจดี" }))).toEqual({
      complete: true,
      firstName: "สมชาย",
      fullName: "สมชาย ใจดี",
      lastName: "ใจดี",
    });
  });

  it("collapses repeated spaces inside a name part", () => {
    expect(readApplicantName(form({ firstName: "ณัฐ  กุล", lastName: "ศรี   สุข" })).fullName).toBe("ณัฐ กุล ศรี สุข");
  });

  it("is incomplete when either part is empty", () => {
    expect(readApplicantName(form({ firstName: "สมชาย", lastName: "  " })).complete).toBe(false);
    expect(readApplicantName(form({ firstName: "", lastName: "ใจดี" })).complete).toBe(false);
  });

  it("accepts the single fullName field of a form rendered before the split", () => {
    expect(readApplicantName(form({ fullName: "สมชาย ใจดี" }))).toEqual({
      complete: true,
      firstName: null,
      fullName: "สมชาย ใจดี",
      lastName: null,
    });
    expect(readApplicantName(form({ fullName: "" })).complete).toBe(false);
  });

  it("prefers the split fields when both shapes are posted", () => {
    expect(readApplicantName(form({ firstName: "สมชาย", fullName: "อื่น", lastName: "ใจดี" })).fullName).toBe("สมชาย ใจดี");
  });
});

describe("splitFullName", () => {
  it("takes the first word as first name and the rest as last name", () => {
    expect(splitFullName("สมชาย ใจดี")).toEqual({ first: "สมชาย", last: "ใจดี" });
    expect(splitFullName("John Paul Smith")).toEqual({ first: "John", last: "Paul Smith" });
  });

  it("handles empty and single-word names", () => {
    expect(splitFullName(null)).toEqual({ first: "", last: "" });
    expect(splitFullName("  สมชาย ")).toEqual({ first: "สมชาย", last: "" });
  });
});
