import { describe, expect, it } from "vitest";

import type { DirectoryProfileRow } from "./matching";
import { buildMemberReview, directoryMemberFields, isSamePerson, type ReviewApplicant } from "./review";

const member = { email: "a@example.com", employee_code: "501234", full_name: "สมชาย ใจดี" };
const directory: DirectoryProfileRow = {
  affiliation: "กฟภ.",
  association_member_code: "12345",
  department: "แผนกทดสอบ",
  first_name: "สมชาย",
  full_name: "นายสมชาย  ใจดี",
  id: "dir-1",
  last_name: "ใจดี",
  title_prefix: "นาย",
};
const application = (checks: ReviewApplicant["checks"], linkedElsewhere = false): ReviewApplicant => ({ applicant: {}, bookingId: "b1", checks, linkedElsewhere });
const all = { employee_code: true, name: true, phone: true };

describe("buildMemberReview", () => {
  it("is ready when every source agrees, with every link ticked", () => {
    const review = buildMemberReview({ applicants: [application(all)], directory, directoryLoaded: true, member });
    expect(review).toMatchObject({ issues: [], verdict: "ready" });
    expect(review.directory?.preselected).toBe(true);
    expect(review.applicants[0].preselected).toBe(true);
  });

  it("does not count a directory that was never imported against the applicant", () => {
    expect(buildMemberReview({ applicants: [application(all)], directory: null, directoryLoaded: false, member }).verdict).toBe("ready");
    expect(buildMemberReview({ applicants: [application(all)], directory: null, directoryLoaded: true, member })).toMatchObject({
      issues: ["ไม่พบรหัสในฐานสมาคม"],
      verdict: "check",
    });
  });

  it("leaves another person's data unticked", () => {
    const other = { ...directory, first_name: "วิภา", full_name: "นางวิภา รักกอล์ฟ", last_name: "รักกอล์ฟ" };
    const review = buildMemberReview({ applicants: [application({ ...all, name: false })], directory: other, directoryLoaded: true, member });
    expect(review.verdict).toBe("check");
    expect(review.directory?.preselected).toBe(false);
    expect(review.applicants[0].preselected).toBe(false);
  });

  it("flags someone who left the directory even when the name matches", () => {
    const review = buildMemberReview({ applicants: [], directory: { ...directory, membership_status: "inactive" }, directoryLoaded: true, member });
    expect(review.directory?.preselected).toBe(false);
    expect(review.issues).toEqual(["พ้นสภาพในฐานสมาคม"]);
  });

  it("keeps the link ticked but asks for a look when only the phone changed", () => {
    const review = buildMemberReview({ applicants: [application({ ...all, phone: false })], directory: null, directoryLoaded: false, member });
    expect(review.applicants[0].preselected).toBe(true);
    expect(review).toMatchObject({ issues: ["เบอร์โทรไม่ตรงกับใบสมัครเรียน"], verdict: "check" });
  });

  it("never ticks a shared phone number or an application someone else holds", () => {
    expect(isSamePerson({ employee_code: false, name: true, phone: true })).toBe(false);
    expect(buildMemberReview({ applicants: [application(all, true)], directory: null, directoryLoaded: false, member }).applicants[0].preselected).toBe(false);
  });

  it("tells an unknown code from an outside applicant", () => {
    expect(buildMemberReview({ applicants: [], directory: null, directoryLoaded: false, member }).verdict).toBe("unmatched");
    expect(buildMemberReview({ applicants: [], directory: null, directoryLoaded: true, member: { ...member, applicant_type: "external", employee_code: null } }).verdict).toBe("external");
  });
});

describe("directoryMemberFields", () => {
  it("fills the unit, association number and spelling, and records the match", () => {
    expect(directoryMemberFields(directory, member, "2026-12-20T00:00:00Z")).toMatchObject({
      association_member_code: "12345",
      department: "แผนกทดสอบ",
      employee_directory_id: "dir-1",
      employee_match_status: "matched",
      first_name: "สมชาย",
      full_name: "นายสมชาย  ใจดี",
      last_name: "ใจดี",
    });
  });

  it("keeps what was typed where the directory is empty", () => {
    const fields = directoryMemberFields({ ...directory, department: null, first_name: null, full_name: "วิภา รักกอล์ฟ", last_name: null }, member, "2026-12-20T00:00:00Z");
    expect(fields).not.toHaveProperty("department");
    expect(fields).not.toHaveProperty("full_name");
    expect(fields.employee_match_status).toBe("mismatch");
  });
});
