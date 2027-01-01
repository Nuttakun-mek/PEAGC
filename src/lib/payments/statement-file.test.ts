import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

import { guessStatementLayout, readStatement } from "./statement";
import { STATEMENT_MAX_BYTES, readStatementFile, statementLineHash } from "./statement-file";

vi.mock("server-only", () => ({}));

const lines = (bytes: Uint8Array) => {
  const file = readStatementFile(bytes);
  if (!file.ok) throw new Error(file.problem);
  return readStatement(file.grid, guessStatementLayout(file.grid)).lines.map((line) => [new Date(line.bookedAt).toLocaleString("sv-SE", { timeZone: "Asia/Bangkok" }).slice(0, 16), line.amount, line.description]);
};
const expected = [["2026-12-30 10:15", 1500, "จาก นาย ทดสอบ หนึ่ง, สาขา 1"]];

const csv = 'รายการเดินบัญชี\r\n"วันที่","เวลา","ถอนเงิน","ฝากเงิน","รายละเอียด"\r\n30/12/2569,10:15,,"1,500.00","จาก นาย ทดสอบ หนึ่ง, สาขา 1"\r\n';

function workbook(date: number, z: string, bookType: XLSX.BookType) {
  const sheet = XLSX.utils.aoa_to_sheet([["บัญชีตัวอย่าง"], [], ["วันที่", "เวลา", "ถอนเงิน", "ฝากเงิน", "รายละเอียด"], [date, 0.4270833, null, 1500, "จาก นาย ทดสอบ หนึ่ง, สาขา 1"]]);
  sheet.A4.z = z;
  sheet.B4.z = "h:mm";
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["คำอธิบายไฟล์"]]), "อ่านก่อน");
  XLSX.utils.book_append_sheet(book, sheet, "รายการ");
  return new Uint8Array(XLSX.write(book, { bookType, type: "array" }));
}

describe("readStatementFile", () => {
  it("reads CSV in UTF-8, in the encoding of Thai Excel and in UTF-16", () => {
    expect(lines(new TextEncoder().encode(csv))).toEqual(expected);
    const thai = Uint8Array.from(csv, (char) => (char.charCodeAt(0) >= 0xe00 ? char.charCodeAt(0) - 0xe00 + 0xa0 : char.charCodeAt(0)));
    expect(lines(thai)).toEqual(expected);
    const tabs = "วันที่\tเวลา\tถอนเงิน\tฝากเงิน\tรายละเอียด\r\n30/12/2569\t10:15\t\t1,500.00\tจาก นาย ทดสอบ หนึ่ง, สาขา 1\r\n";
    const wide = Uint8Array.from([0xff, 0xfe, ...Array.from(tabs, (char) => [char.charCodeAt(0) & 0xff, char.charCodeAt(0) >> 8]).flat()]);
    expect(lines(wide)).toEqual(expected);
  });

  it("reads Excel files, new and old, with dates stored as numbers and the table on the second sheet", () => {
    expect(lines(workbook(46_386, "dd/mm/yyyy", "xlsx"))).toEqual(expected);
    expect(lines(workbook(46_386, "[$-107041E]d mmm yyyy", "biff8"))).toEqual(expected);
    // Some files hold the Buddhist year as if it were the real one: 30/12/2569 in the cell.
    expect(lines(workbook(46_386 + 198_327, "dd/mm/yyyy", "xlsx"))).toEqual(expected);
  });

  it("reads the web page that some banks save as .xls", () => {
    const html = "<html><body><table><tr><td>วันที่</td><td>เวลา</td><td>ฝาก</td><td>รายละเอียด</td></tr><tr><td>30/12/2569</td><td>10:15</td><td>1,500.00</td><td>จาก นาย ทดสอบ หนึ่ง, สาขา 1</td></tr></table></body></html>";
    expect(lines(new TextEncoder().encode(html))).toEqual(expected);
  });

  it("says what is wrong with a file it cannot use", () => {
    expect(readStatementFile(new Uint8Array())).toEqual({ ok: false, problem: "empty" });
    expect(readStatementFile(new TextEncoder().encode("%PDF-1.7 ..."))).toEqual({ ok: false, problem: "pdf" });
    expect(readStatementFile(new Uint8Array(STATEMENT_MAX_BYTES + 1))).toEqual({ ok: false, problem: "too-large" });
    expect(readStatementFile(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]))).toEqual({ ok: false, problem: "unreadable" });
  });

  it("is not held up by a file made to hang the reader", () => {
    // The release of xlsx on npm needs most of a minute for this one (CVE-2024-22363).
    const started = performance.now();
    readStatementFile(new TextEncoder().encode(`<html><table><tr><td>${"<!--".repeat(60_000)}</td></tr></table>`));
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});

describe("statementLineHash", () => {
  it("fits the column and depends on the key only", () => {
    expect(statementLineHash("a|b")).toMatch(/^[0-9a-f]{64}$/);
    expect(statementLineHash("a|b")).toBe(statementLineHash("a|b"));
    expect(statementLineHash("a|b")).not.toBe(statementLineHash("a|c"));
  });
});
