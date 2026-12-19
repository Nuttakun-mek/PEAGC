import { describe, expect, it } from "vitest";

import { HH69_NBSP, hh69WrapText } from "./wrap";

/** One unit per character, without the marks that sit above or below (they take no width). */
const measure = (text: string) => text.replace(/[ัิ-ฺ็-๎]/g, "").length;

describe("hh69WrapText", () => {
  it("keeps a short line whole", () => {
    expect(hh69WrapText("สมัครสำเร็จ", 40, measure)).toEqual(["สมัครสำเร็จ"]);
  });

  it("breaks Thai at word boundaries, never inside a word", () => {
    const lines = hh69WrapText("บันทึกภาพหน้าจอนี้หรือจดเลขที่การจองไว้", 12, measure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe("บันทึกภาพหน้าจอนี้หรือจดเลขที่การจองไว้");
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(12);
    // No line starts with a vowel or tone mark that belongs to the previous character.
    for (const line of lines) expect(line).not.toMatch(/^[ะ-ฺๅ-๎]/);
  });

  it("keeps no-break-space runs (dates) whole and drops the space at the line start", () => {
    const date = (text: string) => text.replace(/ /g, HH69_NBSP);
    const text = `เรียน 3 ครั้ง: ${[date("10 ธ.ค. 69"), date("17 ธ.ค. 69"), date("24 ธ.ค. 69")].join(", ")}`;
    const lines = hh69WrapText(text, 26, measure);
    expect(lines).toEqual([`เรียน 3 ครั้ง: ${date("10 ธ.ค. 69")},`, `${date("17 ธ.ค. 69")}, ${date("24 ธ.ค. 69")}`]);
  });

  it("breaks a word longer than the line between characters, keeping marks on their letter", () => {
    const lines = hh69WrapText("ABCDEFGHIJ", 4, measure);
    expect(lines).toEqual(["ABCD", "EFGH", "IJ"]);
    const thai = hh69WrapText("กี่ที่นั่ง", 2, () => 3);
    for (const line of thai) expect(line).not.toMatch(/^[ัิ-ฺ็-๎]/);
  });

  it("starts a new line at each line break", () => {
    expect(hh69WrapText("โทร 02-590-5555\nLINE @peagc", 40, measure)).toEqual(["โทร 02-590-5555", "LINE @peagc"]);
  });
});
