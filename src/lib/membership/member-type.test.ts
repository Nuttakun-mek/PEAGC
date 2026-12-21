import { describe, expect, it } from "vitest";

import { generalType, instructorType, memberTypeFailure, memberTypeProblem, parseTeachingLoad, teachingLoadText } from "./member-type";

const types = [
  { id: "t", is_instructor: true, name: "ผู้สอน" },
  { id: "g", is_instructor: false, name: "สมาชิกทั่วไป" },
];

describe("member types", () => {
  it("finds the two types by what they mean, not by name or order", () => {
    expect(generalType(types)?.id).toBe("g");
    expect(instructorType(types)?.id).toBe("t");
    expect(instructorType([types[1]])).toBeNull();
  });

  it("says what an instructor still has ahead", () => {
    expect(teachingLoadText(parseTeachingLoad({ classes: 148, groups: 15, programs: 0, slots: 2 }))).toBe("15 กลุ่ม · 148 คาบ · 2 รอบของชมรม");
    expect(teachingLoadText(parseTeachingLoad({ classes: 0, groups: 0, programs: 0, slots: 0 }))).toBeNull();
    expect(teachingLoadText(parseTeachingLoad(null))).toBeNull();
  });

  it("turns the database's answer into a reason in Thai", () => {
    expect(memberTypeFailure("changed", null)).toBeNull();
    expect(memberTypeFailure("has-classes", null)).toBe("has-classes");
    expect(memberTypeFailure("odd", null)).toBe("failed");
    expect(memberTypeFailure(null, "schema-outdated")).toBe("outdated");
    expect(memberTypeProblem("no-login")).toContain("ยังไม่มีบัญชี");
    expect(memberTypeProblem("failed")).toContain("ลองบันทึกอีกครั้ง");
  });
});
