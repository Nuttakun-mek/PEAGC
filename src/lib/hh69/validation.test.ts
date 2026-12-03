import { describe, expect, it } from "vitest";

import {
  HH69_FORMAT_ONLY,
  hh69ApplicantProblemMessage,
  hh69BookingRequestSchema,
  hh69NormalizeEmpId,
  hh69NormalizePhone,
  hh69ThaiDigits,
  hh69ValidateApplicant,
} from "./validation";

const allRequired = { require_line_id: true, require_member_no: true, require_nickname: true };

const valid = {
  emp_id: "501234",
  first_name: "สมชาย",
  last_name: "ใจดี",
  line_id: "somchai.j",
  member_no: "A-1024",
  nickname: "ชาย",
  phone: "0812345678",
};

describe("hh69ThaiDigits / normalizers", () => {
  it("turns Thai digits into Arabic digits", () => {
    expect(hh69ThaiDigits("๐๑๒๓๔๕๖๗๘๙")).toBe("0123456789");
    expect(hh69ThaiDigits("รหัส ๕๐๑")).toBe("รหัส 501");
  });

  it("normalizes employee codes like the database (no spaces, upper case)", () => {
    expect(hh69NormalizeEmpId(" uat ๐๐1 ")).toBe("UAT001");
    expect(hh69NormalizeEmpId("ab-12\t34")).toBe("AB-1234");
  });

  it("keeps phone digits only, converts +66 and Thai digits, rejects letters", () => {
    expect(hh69NormalizePhone("081-234-5678")).toBe("0812345678");
    expect(hh69NormalizePhone("(081) 234 5678")).toBe("0812345678");
    expect(hh69NormalizePhone("+66 81 234 5678")).toBe("0812345678");
    expect(hh69NormalizePhone("๐๘๑๒๓๔๕๖๗๘")).toBe("0812345678");
    expect(hh69NormalizePhone("02-590-5555")).toBe("025905555");
    expect(hh69NormalizePhone("08a1234567")).toBeNull();
    expect(hh69NormalizePhone("   ")).toBe("");
  });
});

describe("hh69ValidateApplicant", () => {
  it("accepts a complete applicant and returns database-ready values", () => {
    const result = hh69ValidateApplicant(
      { ...valid, emp_id: " ab ๑๒๓๔ ", first_name: "  สมชาย ", phone: "๐๘๑-๒๓๔-๕๖๗๘" },
      allRequired,
    );
    expect(result).toEqual({
      ok: true,
      value: { ...valid, emp_id: "AB1234", phone: "0812345678" },
    });
  });

  it("turns empty optional fields into null", () => {
    const result = hh69ValidateApplicant({ ...valid, line_id: " ", member_no: "", nickname: "" }, HH69_FORMAT_ONLY);
    expect(result.ok && result.value).toMatchObject({ line_id: null, member_no: null, nickname: null });
  });

  it("requires nickname / member_no / line_id only when the cohort says so", () => {
    const blank = { ...valid, line_id: "", member_no: "", nickname: "" };
    expect(hh69ValidateApplicant(blank, HH69_FORMAT_ONLY).ok).toBe(true);
    const result = hh69ValidateApplicant(blank, allRequired);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields).toEqual(["nickname", "member_no", "line_id"]);
      expect(result.errors.member_no).toBe("กรุณากรอกหมายเลขสมาชิกสมาคมสโมสร");
    }
    const onlyLine = hh69ValidateApplicant(blank, { ...HH69_FORMAT_ONLY, require_line_id: true });
    expect(!onlyLine.ok && onlyLine.fields).toEqual(["line_id"]);
  });

  it("checks the employee code pattern (4–12 of 0-9 A-Z -)", () => {
    for (const bad of ["12", "1234567890123", "รหัส1234", "AB_1234", "AB.12"]) {
      const result = hh69ValidateApplicant({ ...valid, emp_id: bad }, HH69_FORMAT_ONLY);
      expect(!result.ok && result.fields, bad).toEqual(["emp_id"]);
    }
    for (const good of ["1234", "ab-12", "๑๒๓๔๕๖", "A1B2C3D4E5F6"]) {
      expect(hh69ValidateApplicant({ ...valid, emp_id: good }, HH69_FORMAT_ONLY).ok, good).toBe(true);
    }
  });

  it("checks the phone (0 then 8–9 digits)", () => {
    for (const bad of ["812345678", "08123", "081234567890", "08a1234567"]) {
      const result = hh69ValidateApplicant({ ...valid, phone: bad }, HH69_FORMAT_ONLY);
      expect(!result.ok && result.fields, bad).toEqual(["phone"]);
    }
    const empty = hh69ValidateApplicant({ ...valid, phone: "" }, HH69_FORMAT_ONLY);
    expect(!empty.ok && empty.errors.phone).toBe("กรุณากรอกเบอร์โทรศัพท์");
    expect(hh69ValidateApplicant({ ...valid, phone: "025905555" }, HH69_FORMAT_ONLY).ok).toBe(true);
  });

  it("lists every problem in form order, with Thai messages", () => {
    const result = hh69ValidateApplicant({ phone: "abc" }, allRequired);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fields).toEqual(["first_name", "last_name", "nickname", "emp_id", "member_no", "phone", "line_id"]);
      expect(result.errors.first_name).toBe("กรุณากรอกชื่อ");
      expect(hh69ApplicantProblemMessage(["first_name", "phone"])).toBe("ยังกรอกไม่ครบหรือไม่ถูกต้อง 2 ช่อง: ชื่อ, เบอร์โทรศัพท์");
    }
  });

  it("treats non-objects and non-string values as empty", () => {
    expect(hh69ValidateApplicant(null, HH69_FORMAT_ONLY).ok).toBe(false);
    expect(hh69ValidateApplicant("x", HH69_FORMAT_ONLY).ok).toBe(false);
    const numeric = hh69ValidateApplicant({ ...valid, emp_id: 501234 }, HH69_FORMAT_ONLY);
    expect(numeric.ok && numeric.value.emp_id).toBe("501234");
    const object = hh69ValidateApplicant({ ...valid, first_name: { a: 1 } }, HH69_FORMAT_ONLY);
    expect(!object.ok && object.fields).toEqual(["first_name"]);
  });
});

describe("hh69BookingRequestSchema", () => {
  const request = {
    applicant: valid,
    cohortId: "3c9d2b7e-5f1a-4d6c-9b2e-7a8f0e1d2c3b",
    roundIds: ["0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b21"],
    termsVersion: 3,
    turnstileToken: "",
  };

  it("accepts a well-formed request", () => {
    expect(hh69BookingRequestSchema.safeParse(request).success).toBe(true);
  });

  it("rejects no rounds, more than 5, bad ids and a fractional terms version", () => {
    expect(hh69BookingRequestSchema.safeParse({ ...request, roundIds: [] }).success).toBe(false);
    expect(hh69BookingRequestSchema.safeParse({ ...request, roundIds: Array(6).fill(request.roundIds[0]) }).success).toBe(false);
    expect(hh69BookingRequestSchema.safeParse({ ...request, roundIds: ["x"] }).success).toBe(false);
    expect(hh69BookingRequestSchema.safeParse({ ...request, cohortId: "1; drop table" }).success).toBe(false);
    expect(hh69BookingRequestSchema.safeParse({ ...request, termsVersion: 1.5 }).success).toBe(false);
  });
});
