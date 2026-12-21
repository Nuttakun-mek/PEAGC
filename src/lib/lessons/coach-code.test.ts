import { describe, expect, it } from "vitest";

import {
  type CoachCodeBook,
  coachCode,
  coachCodeChanges,
  coachCodeFailure,
  coachCodeHint,
  coachCodeProblem,
  nextCodeNo,
  parseCodeNo,
  parseCodePrefix,
  parseTypeLetters,
  parseTypeName,
} from "./coach-code";

const row = (coach_id: string, type_id: string, code_no: number) => ({ code: "", code_no, coach_id, type_id });
const book: CoachCodeBook = {
  prefix: "PEAGC",
  rows: [row("a", "tp", 1), row("archived", "tp", 4), row("b", "gi", 1)],
  types: [
    { code: "TP", id: "tp", name: "Teaching Pro" },
    { code: "GI", id: "gi", name: "Golf Instructor" },
    { code: "JR", id: "jr", name: "Junior" },
  ],
};
const none = { no: null, typeId: null };

describe("instructor codes", () => {
  it("pads the number to two digits and lets it grow", () => {
    expect([1, 12, 123].map((no) => coachCode("PEAGC", "TP", no))).toEqual(["PEAGC-TP-01", "PEAGC-TP-12", "PEAGC-TP-123"]);
    expect(coachCode("PEAGC", "TP/GI", 1)).toBe("PEAGC-TP/GI-01");
  });

  it("counts on from the highest number of the type, archived instructors included", () => {
    expect(nextCodeNo(book.rows, "tp")).toBe(5);
    expect(nextCodeNo(book.rows, "jr")).toBe(1);
    expect(nextCodeNo([row("a", "tp", 999)], "tp")).toBeNull();
  });

  it("checks letters, prefix, name and number as the database does", () => {
    expect(["tp", " tp/gi ", "", "TOOLNG", "T1", "โปร", "TP/", "A/B/C"].map(parseTypeLetters)).toEqual(["TP", "TP/GI", null, null, null, null, null, null]);
    expect(["peagc", "A", "PEA-GC", "GOLF2026", "ABCDEFGHIJK"].map(parseCodePrefix)).toEqual(["PEAGC", null, null, "GOLF2026", null]);
    expect([" ครู ", " ", "ก".repeat(80), "ก".repeat(81)].map(parseTypeName)).toEqual(["ครู", null, "ก".repeat(80), null]);
    expect(["", "07", "999", "0", "1000", "1.5", "-1", "x"].map(parseCodeNo)).toEqual([null, 7, 999, "invalid", "invalid", "invalid", "invalid", "invalid"]);
  });

  it("sends nothing when the code stays as it is", () => {
    const saved = { no: 1, typeId: "tp" };
    expect(coachCodeChanges(none, null, null)).toBe(false);
    expect(coachCodeChanges(saved, "tp", 1)).toBe(false);
    expect(coachCodeChanges(saved, "tp", null)).toBe(false);
    expect(coachCodeChanges(saved, "tp", 2)).toBe(true);
    expect(coachCodeChanges(saved, "gi", 1)).toBe(true);
    expect(coachCodeChanges(saved, null, null)).toBe(true);
    expect(coachCodeChanges(none, "tp", null)).toBe(true);
  });

  it("says which code the form will give", () => {
    const hint = (typeId: string, no: string, saved: { no: number | null; typeId: string | null } = none, coachId?: string) => coachCodeHint({ book, coachId, no, saved, typeId });
    expect(hint("tp", "")).toEqual({ problem: false, text: "เว้นว่าง = เลขถัดไป จะได้รหัส PEAGC-TP-05" });
    expect(hint("tp", "2").text).toBe("จะได้รหัส PEAGC-TP-02");
    expect(hint("tp", "4")).toEqual({ problem: true, text: "รหัส PEAGC-TP-04 มีผู้สอนคนอื่นใช้แล้ว" });
    expect(hint("tp", "0").problem).toBe(true);
    const saved = { no: 1, typeId: "tp" };
    expect(hint("tp", "1", saved, "a").text).toBe("รหัสตอนนี้ PEAGC-TP-01");
    expect(hint("tp", "", saved, "a").text).toBe("เว้นว่าง = ใช้รหัสเดิม PEAGC-TP-01");
    expect(hint("", "", saved, "a").text).toBe("บันทึกแล้วผู้สอนคนนี้จะไม่มีรหัส");
    expect(hint("", "").text).toBe("เลือกประเภทแล้วระบบจะออกเลขให้");
  });

  it("turns the database's answer into a reason", () => {
    expect(coachCodeFailure("code-set", null)).toBeNull();
    expect(coachCodeFailure("code-cleared", null)).toBeNull();
    expect(coachCodeFailure("code-taken", null)).toBe("code-taken");
    expect(coachCodeFailure(null, null)).toBe("failed");
    expect(coachCodeFailure(null, "schema-outdated")).toBe("outdated");
    expect(coachCodeProblem("code-taken")).toContain("เลขนี้มีผู้สอนคนอื่นใช้แล้ว");
    expect(coachCodeProblem("something-else")).toContain("ลองให้รหัสอีกครั้ง");
  });
});
