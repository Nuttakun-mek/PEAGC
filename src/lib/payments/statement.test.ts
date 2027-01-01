import { describe, expect, it } from "vitest";

import {
  type StatementGrid,
  guessStatementLayout,
  readStatement,
  statementAmount,
  statementColumnChoices,
  statementDate,
  statementDirection,
  statementTime,
} from "./statement";

const read = (grid: StatementGrid) => readStatement(grid, guessStatementLayout(grid));
/** Bangkok wall time of a line, to compare with what stands in the file. */
const clock = (iso: string) => new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Bangkok" }).slice(0, 16);

describe("cells", () => {
  it("reads the dates Thai banks write", () => {
    for (const text of ["30/12/2569", "30-12-2026", "30.12.69", "30/12/26", "2026-12-30", "2569-12-30", "30 ธ.ค. 2569", "30 ธันวาคม 2569", "30 ธ.ค. 69", "30-DEC-26", "30 Dec 2026", "30DEC2026", "30122569", "20261230"]) {
      expect(statementDate(text)?.day, text).toBe("2026-12-30");
    }
    expect(statementDate("1/2/2569")?.day).toBe("2026-02-01");
    expect(statementDate("12/30/2026", true)?.day).toBe("2026-12-30");
    expect(statementDate("30/12/2569 10:15:22")).toEqual({ day: "2026-12-30", rest: " 10:15:22" });
  });

  it("does not take a day that does not exist, or text, for a date", () => {
    for (const text of ["31/02/2569", "30/13/2569", "0/12/2569", "", "ยอดยกมา", "รวม", "1,500.00", "12:30", "30 xyz 2026", "30/12/1995"]) expect(statementDate(text), text).toBeNull();
  });

  it("reads the time in its own column and after the date", () => {
    expect(statementTime("10:15")).toBe("10:15");
    expect(statementTime("9:05:59")).toBe("09:05");
    expect(statementTime("10.15 น.")).toBe("10:15");
    expect(statementTime(" 02:15 PM")).toBe("14:15");
    expect(statementTime("12:05 AM")).toBe("00:05");
    expect(statementTime("T10:15:00.000")).toBe("10:15");
    expect(statementTime("1015", { compact: true })).toBe("10:15");
    for (const text of ["1015", "", "24:10", "10:75", "30-12-26", "K PLUS"]) expect(statementTime(text), text).toBeNull();
  });

  it("reads amounts, and money out as negative", () => {
    expect(statementAmount("1,500.00")).toBe(1500);
    expect(statementAmount("+1,500.50")).toBe(1500.5);
    expect(statementAmount("฿ 1,500 บาท")).toBe(1500);
    expect(statementAmount("1,500.00 CR")).toBe(1500);
    for (const text of ["-1,500.00", "1,500.00-", "(1,500.00)", "1500 DR", "−1,500.00"]) expect(statementAmount(text), text).toBe(-1500);
    for (const text of ["", "-", "X1234", "10:15", "30/12/2569"]) expect(statementAmount(text), text).toBeNull();
    expect(statementAmount("0.00")).toBe(0);
  });

  it("reads which way the money went", () => {
    for (const text of ["CR", "Cr.", "ฝาก", "เงินเข้า", "X1", "+", "รับโอนเงิน"]) expect(statementDirection(text), text).toBe("in");
    for (const text of ["DR", "ถอน", "เงินออก", "X2", "-", "โอนเงิน"]) expect(statementDirection(text), text).toBe("out");
    expect(statementDirection("ค่าธรรมเนียม")).toBeNull();
  });
});

describe("bank layouts", () => {
  it("deposits and withdrawals in two columns, the period above the table, a total below it", () => {
    const reading = read([
      ["รายการเดินบัญชีเงินฝากออมทรัพย์"],
      ["ชื่อบัญชี", "ชมรมตัวอย่าง", "", "วันที่ 01/12/2569 - 30/12/2569"],
      [],
      ["วันที่", "เวลา/วันที่มีผล", "รายการ", "ถอนเงิน (บาท)", "ฝากเงิน (บาท)", "ยอดคงเหลือ (บาท)", "ช่องทาง", "รายละเอียด"],
      ["01-12-69", "", "ยอดยกมา", "", "", "20,000.00", "", ""],
      ["29-12-69", "18:02", "โอนเงิน", "500.00", "", "19,500.00", "K PLUS", "โอนไป X1111"],
      ["30-12-69", "10:15", "รับโอนเงิน", "", "1,500.00", "21,000.00", "K PLUS", "จาก X2222 นาย ทดสอบ หนึ่ง++"],
      ["30-12-69", "10:16", "รับโอนเงิน", "", "1,500.00", "22,500.00", "Internet", "จาก X3333 นาง ทดสอบ สอง++"],
      ["", "", "รวม 2 รายการ", "", "3,000.00", "", "", ""],
    ]);
    expect(reading).toMatchObject({ bothWays: false, from: "2026-12-01", other: 2, to: "2026-12-30", unreadable: 1 });
    expect(reading.lines.map((line) => [clock(line.bookedAt), line.amount, line.description, line.hasTime])).toEqual([
      ["2026-12-30 10:15", 1500, "จาก X2222 นาย ทดสอบ หนึ่ง++", true],
      ["2026-12-30 10:16", 1500, "จาก X3333 นาง ทดสอบ สอง++", true],
    ]);
  });

  it("English headers with debit and credit amounts, a balance sign and a cheque number", () => {
    const reading = read([
      ["Account Number", "Date", "Time", "Transaction Code", "Channel", "Cheque Number", "Debit Amount", "Credit Amount", "Balance Sign", "Balance Amount", "Description"],
      ["0000000000", "30/12/2026", "09:01", "X2", "ENET", "", "200.00", "", "+", "800.00", "Transfer to TEST"],
      ["0000000000", "30/12/2026", "09:02", "X1", "ENET", "", "", "1500.00", "+", "2300.00", "TEST PAYER ONE"],
    ]);
    expect(reading.lines).toHaveLength(1);
    expect(reading.lines[0]).toMatchObject({ amount: 1500, description: "TEST PAYER ONE" });
    expect(reading).toMatchObject({ bothWays: false, other: 1 });
  });

  it("one signed amount column and the time in the date column", () => {
    const reading = read([
      ["วันที่และเวลา", "รายการ", "จำนวนเงิน", "ยอดเงินคงเหลือ", "ผู้โอน", "เลขที่อ้างอิง"],
      ["30/12/2569 10:15:22", "รับเงิน", "+1,500.00", "5,000.00", "ทดสอบ หนึ่ง", "REF0001TEST"],
      ["30/12/2569 11:00:00", "จ่ายบิล", "-250.00", "4,750.00", "", ""],
    ]);
    expect(reading.lines).toHaveLength(1);
    expect(reading.lines[0]).toMatchObject({ amount: 1500, counterparty: "ทดสอบ หนึ่ง", hasTime: true, reference: "REF0001TEST" });
    expect(clock(reading.lines[0].bookedAt)).toBe("2026-12-30 10:15");
    expect(reading.bothWays).toBe(false);
  });

  it("one amount column without a sign, and another that says in or out", () => {
    const grid = [
      ["Date", "Transaction", "Amount", "DR/CR", "Details"],
      ["30 Dec 2026", "Transfer", "1,500.00", "CR", "TEST ONE"],
      ["30 Dec 2026", "Fee", "10.00", "DR", ""],
    ];
    expect(guessStatementLayout(grid).columns).toMatchObject({ amount: 2, direction: 3 });
    const reading = read(grid);
    expect(reading.lines.map((line) => line.amount)).toEqual([1500]);
    expect(reading).toMatchObject({ bothWays: false, other: 1 });
    expect(reading.lines[0].hasTime).toBe(false);
  });

  it("says so when nothing tells money in from money out", () => {
    const grid = [
      ["วันที่", "รายละเอียด", "จำนวนเงิน"],
      ["30/12/2569", "ทดสอบ หนึ่ง", "1,500.00"],
      ["30/12/2569", "ค่าไฟ", "900.00"],
    ];
    const reading = read(grid);
    expect(reading.bothWays).toBe(true);
    expect(reading.lines).toHaveLength(2);
  });

  it("month before day when the file was saved on an American computer", () => {
    const reading = read([
      ["Date", "Deposit"],
      ["12/09/2026", "1500"],
      ["12/30/2026", "1500"],
    ]);
    expect(reading).toMatchObject({ from: "2026-12-09", to: "2026-12-30" });
  });

  it("does not take the receiver, a cheque number or the day a cheque clears for something else", () => {
    const { columns } = guessStatementLayout([
      ["วันที่มีผล", "วันที่ทำรายการ", "เลขที่เช็ค", "ชื่อบัญชีผู้รับเงิน", "ถอนเงิน", "ฝากเงิน", "คำอธิบาย"],
      ["31/12/2569", "30/12/2569", "", "ชมรมตัวอย่าง", "", "1,500.00", "โอน"],
    ]);
    expect(columns).toMatchObject({ amount: 5, date: 1, description: 6 });
    expect(columns.counterparty).toBeUndefined();
    expect(columns.reference).toBeUndefined();
  });

  it("offers the columns when there is no header row, and lets the person finish the job", () => {
    const grid = [
      ["30/12/2569", "10:15", "1,500.00", "ทดสอบ หนึ่ง"],
      ["30/12/2569", "10:20", "1,500.00", "ทดสอบ สอง"],
    ];
    const layout = guessStatementLayout(grid);
    expect(layout).toMatchObject({ columns: { date: 0 }, headerRow: -1 });
    expect(readStatement(grid, layout).lines).toHaveLength(0);
    expect(statementColumnChoices(grid, layout.headerRow)).toMatchObject([{ index: 0, label: "A", sample: "30/12/2569" }, {}, { index: 2, sample: "1,500.00" }, {}]);
    const reading = readStatement(grid, { ...layout, columns: { amount: 2, date: 0, description: 3, time: 1 } });
    expect(reading.lines.map((line) => clock(line.bookedAt))).toEqual(["2026-12-30 10:15", "2026-12-30 10:20"]);
  });

  it("names the columns with their letter, header and an example", () => {
    const grid = [["Date", "Deposit", ""], ["30/12/2026", "", ""], ["30/12/2026", "1500", ""]];
    expect(statementColumnChoices(grid, 0)).toEqual([
      { index: 0, label: "A · Date", sample: "30/12/2026" },
      { index: 1, label: "B · Deposit", sample: "1500" },
    ]);
  });
});

describe("repeated lines", () => {
  const header = ["วันที่", "เวลา", "ฝาก", "คงเหลือ", "รายละเอียด"];

  it("stores a line that stands twice in the file once: the balance is the same", () => {
    const line = ["30/12/2569", "10:15", "1,500.00", "9,000.00", "รับโอน"];
    expect(read([header, line, line]).lines).toHaveLength(1);
  });

  it("keeps two people who paid the same fee in the same minute", () => {
    const withBalance = read([header, ["30/12/2569", "10:15", "1,500.00", "9,000.00", "รับโอน"], ["30/12/2569", "10:15", "1,500.00", "10,500.00", "รับโอน"]]);
    expect(new Set(withBalance.lines.map((line) => line.key)).size).toBe(2);
    const plain = ["30/12/2569", "10:15", "1,500.00", "", "รับโอน"];
    const without = read([header, plain, plain]);
    expect(new Set(without.lines.map((line) => line.key)).size).toBe(2);
  });

  it("gives the same line the same key in a file of another period", () => {
    const one = ["30/12/2569", "10:15", "1,500.00", "", "รับโอน  จาก ก"];
    const longer = read([header, ["29/12/2569", "08:00", "700.00", "", "อื่น"], one]).lines;
    const shorter = read([header, ["30-12-69", "10:15:41", "1500", "", "รับโอน จาก ก"]]).lines;
    expect(longer[1].key).toBe(shorter[0].key);
  });

  it("treats 00:00 on every line as a statement without times", () => {
    const reading = read([header, ["30/12/2569", "00:00", "1,500.00", "1", "ก"], ["29/12/2569", "00:00", "1,500.00", "2", "ข"]]);
    expect(reading.lines.map((line) => line.hasTime)).toEqual([false, false]);
  });
});
