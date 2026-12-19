import * as XLSX from "xlsx";

import { hh69BookingRows, hh69ExportHeader, hh69GroupHeader, hh69GroupRows } from "./admin-export";
import type { Hh69Schedule } from "./series";

/**
 * The Excel file (.xlsx) of one project, built on the server for /admin/enroll/export (only the
 * route imports this, so the xlsx library never reaches a browser bundle):
 * sheet "ผู้สมัคร" (every booking, booking order) and sheet "กลุ่มเรียน" (each class group).
 * Cells are typed: text stays text (phone numbers and employee codes keep their leading zeros, and
 * a name typed as "=1+1" is text, never a formula); counts are numbers.
 */

export const HH69_XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Cell = string | number;

/** A sheet with a filter on the header row and columns as wide as their longest value (Thai counts by characters). */
function sheet(header: string[], rows: Cell[][], maxWidth: number) {
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws["!cols"] = header.map((title, column) => {
    const longest = Math.max(title.length, ...rows.map((row) => String(row[column] ?? "").length));
    return { wch: Math.min(maxWidth, Math.max(8, longest + 2)) };
  });
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ e: { c: header.length - 1, r: rows.length }, s: { c: 0, r: 0 } }) };
  return ws;
}

export function hh69BookingsXlsx(
  title: string,
  rounds: Parameters<typeof hh69GroupRows>[0],
  bookings: Parameters<typeof hh69BookingRows>[1],
  schedule?: Hh69Schedule,
): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  workbook.Props = { Title: title };
  XLSX.utils.book_append_sheet(workbook, sheet(hh69ExportHeader, hh69BookingRows(rounds, bookings, schedule), 40), "ผู้สมัคร");
  XLSX.utils.book_append_sheet(workbook, sheet(hh69GroupHeader, hh69GroupRows(rounds, schedule), 60), "กลุ่มเรียน");
  return XLSX.write(workbook, { bookSST: true, bookType: "xlsx", compression: true, type: "array" }) as ArrayBuffer;
}
