import "server-only";

import { createHash } from "node:crypto";

import * as XLSX from "xlsx";

import { decodeTextFile } from "@/lib/text-integrity";

import { type StatementGrid, guessStatementLayout } from "./statement";

/** The file travels inside the form; the hosting platform takes about 4.5 MB per request. */
export const STATEMENT_MAX_BYTES = 4 * 1024 * 1024;
const MAX_ROWS = 10_000;
const MAX_COLUMNS = 60;

export const statementFileProblems = {
  empty: "ไฟล์นี้ไม่มีข้อมูล เลือกไฟล์รายการเดินบัญชีจากธนาคาร",
  locked: "ไฟล์นี้มีรหัสผ่าน เปิดใน Excel แล้วบันทึกเป็นไฟล์ใหม่ที่ไม่มีรหัสผ่านก่อน",
  pdf: "ไฟล์ PDF อ่านไม่ได้ ดาวน์โหลดรายการเดินบัญชีจากธนาคารเป็น CSV หรือ Excel",
  "too-large": "ไฟล์ใหญ่เกิน 4 MB เลือกช่วงวันที่ให้สั้นลงแล้วดาวน์โหลดใหม่",
  unreadable: "เปิดไฟล์นี้ไม่ได้ ใช้ไฟล์ CSV หรือ Excel ที่ดาวน์โหลดจากธนาคาร",
} as const;

export type StatementFile = { grid: StatementGrid; ok: true } | { ok: false; problem: keyof typeof statementFileProblems };

/** A number, or a date as Excel stores it, as the text the parser reads. */
function numberText(cell: XLSX.CellObject, date1904: boolean) {
  const value = Number(cell.v);
  if (!XLSX.SSF.is_date(String(cell.z ?? ""))) return String(Math.round(value * 1e6) / 1e6);
  // Half a second more, so 10:15 stored as 10:14:59.99 stays 10:15.
  const parts = XLSX.SSF.parse_date_code(value + 0.5 / 86_400, { date1904 });
  if (!parts) return "";
  const two = (part: number) => String(part).padStart(2, "0");
  const time = `${two(parts.H)}:${two(parts.M)}`;
  if (value < 1) return time;
  return `${parts.y}-${two(parts.m)}-${two(parts.d)}${value % 1 ? ` ${time}` : ""}`;
}

function sheetGrid(sheet: XLSX.WorkSheet, date1904: boolean): StatementGrid {
  if (!sheet["!ref"]) return [];
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const grid: StatementGrid = [];
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + MAX_ROWS); r += 1) {
    const row: string[] = [];
    for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + MAX_COLUMNS); c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ c, r })] as XLSX.CellObject | undefined;
      row.push(cell?.t === "n" ? numberText(cell, date1904) : cell?.t === "s" ? String(cell.v ?? "").trim() : "");
    }
    if (row.some(Boolean)) grid.push(row);
  }
  return grid;
}

const startsWith = (bytes: Uint8Array, ...head: number[]) => head.every((value, index) => bytes[index] === value);

/**
 * The cells of a statement file: Excel (new and old), CSV with any separator, or the HTML table some
 * banks call ".xls". The content decides, not the file name. Nothing of the file is kept or logged.
 */
export function readStatementFile(bytes: Uint8Array): StatementFile {
  if (!bytes.length) return { ok: false, problem: "empty" };
  if (bytes.length > STATEMENT_MAX_BYTES) return { ok: false, problem: "too-large" };
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46)) return { ok: false, problem: "pdf" };

  const excel = startsWith(bytes, 0x50, 0x4b) || startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0);
  try {
    const text = startsWith(bytes, 0xff, 0xfe) ? new TextDecoder("utf-16le").decode(bytes) : excel ? "" : decodeTextFile(bytes).text;
    // `raw` keeps the cells of a text file as they were typed: no guessing at dates or numbers.
    const book = excel ? XLSX.read(bytes, { cellFormula: false, cellHTML: false, cellNF: true, type: "array" }) : XLSX.read(text, { raw: true, type: "string" });
    const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
    const grids = book.SheetNames.map((name) => sheetGrid(book.Sheets[name], date1904)).filter((grid) => grid.length);
    if (!grids.length) return { ok: false, problem: "empty" };
    return { grid: grids.find((grid) => guessStatementLayout(grid).headerRow >= 0) ?? grids[0], ok: true };
  } catch (error) {
    return { ok: false, problem: error instanceof Error && /password|encrypt/i.test(error.message) ? "locked" : "unreadable" };
  }
}

/** What `bank_statement_lines.line_hash` holds for a line's key. */
export function statementLineHash(key: string) {
  return createHash("sha256").update(key).digest("hex");
}
