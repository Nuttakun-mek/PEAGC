// Reads the money that came in out of a bank statement file. Pure: rows of text cells go in (see
// statement-file.ts for CSV and Excel), lines to store come out.
//
// Every bank lays its file out differently and changes it without notice, so nothing here depends
// on one bank: the header row is found by its words, the columns are guessed from the header and
// the cells below it, and the person importing sees the result and can correct each column.

export type StatementGrid = string[][];

/** The columns a person can correct, in the order they are asked. */
export const statementColumns = ["date", "time", "amount", "direction", "counterparty", "description", "reference"] as const;
export type StatementColumn = (typeof statementColumns)[number];

export type StatementLayout = {
  /** Only used to tell a repeated line from a second transfer that looks the same. */
  balance?: number;
  columns: Partial<Record<StatementColumn, number>>;
  /** Index of the row with the column names; -1 when there is none. */
  headerRow: number;
};

export type StatementEntry = {
  amount: number;
  /** ISO instant; midnight in Bangkok when the statement gives no time. */
  bookedAt: string;
  counterparty: string | null;
  description: string | null;
  hasTime: boolean;
  /** The same line gives the same key in every file; the server stores its hash. */
  key: string;
  reference: string | null;
};

export type StatementReading = {
  /** One column holds all amounts and nothing says which way the money went, so money out may be in `lines`. */
  bothWays: boolean;
  /** First and last day in the file, money out included: what the file covers. */
  from: string | null;
  lines: StatementEntry[];
  /** Rows with a date but no money coming in. */
  other: number;
  to: string | null;
  /** Money coming in without a readable date (often the total at the end). */
  unreadable: number;
};

// ---------- cells ----------

const months: Array<[pattern: RegExp, month: number]> = [
  [/^(ม\.?ค|มกรา|jan)/i, 1],
  [/^(ก\.?พ|กุมภา|feb)/i, 2],
  [/^(มี\.?ค|มีนา|mar)/i, 3],
  [/^(เม\.?ย|เมษา|apr)/i, 4],
  [/^(พ\.?ค|พฤษภา|may)/i, 5],
  [/^(มิ\.?ย|มิถุนา|jun)/i, 6],
  [/^(ก\.?ค|กรกฎา|jul)/i, 7],
  [/^(ส\.?ค|สิงหา|aug)/i, 8],
  [/^(ก\.?ย|กันยา|sep)/i, 9],
  [/^(ต\.?ค|ตุลา|oct)/i, 10],
  [/^(พ\.?ย|พฤศจิกา|nov)/i, 11],
  [/^(ธ\.?ค|ธันวา|dec)/i, 12],
];

/** 2569 → 2026, 69 → 2026, 26 → 2026. */
function fullYear(text: string) {
  const year = Number(text);
  if (text.length === 2) return year >= 50 ? 2500 + year - 543 : 2000 + year;
  return year > 2400 ? year - 543 : year;
}

function isoDay(year: number, month: number, day: number) {
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : null;
}

/** The date a cell starts with, and what follows it (some banks put the time in the same cell). */
export function statementDate(text: string, monthFirst = false): { day: string; rest: string } | null {
  const value = text.trim();
  const found = (match: RegExpExecArray, year: string, month: number, day: string) => {
    const iso = isoDay(fullYear(year), month, Number(day));
    return iso ? { day: iso, rest: value.slice(match[0].length) } : null;
  };

  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(value);
  if (match) return found(match, match[1], Number(match[2]), match[3]);
  match = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/.exec(value);
  if (match) return monthFirst ? found(match, match[3], Number(match[1]), match[2]) : found(match, match[3], Number(match[2]), match[1]);
  match = /^(\d{1,2})[-/. ]*([a-zก-๙][a-zก-๙.]*)[-/, ]*(\d{4}|\d{2})(?!\d)/i.exec(value);
  if (match) {
    const name = match[2];
    const month = months.find(([pattern]) => pattern.test(name))?.[1];
    return month ? found(match, match[3], month, match[1]) : null;
  }
  // 30122569 or 20261230
  match = /^(\d{2})(\d{2})(\d{4})(?!\d)/.exec(value);
  const compact = match && found(match, match[3], Number(match[2]), match[1]);
  if (compact) return compact;
  match = /^(\d{4})(\d{2})(\d{2})(?!\d)/.exec(value);
  return match && found(match, match[1], Number(match[2]), match[3]);
}

/** "10:15", "10.15.30", "10:15 น.", "02:15 PM"; in a column of its own also "1015" → "10:15". */
export function statementTime(text: string, { compact = false }: { compact?: boolean } = {}): string | null {
  const value = text.trim().replace(/^[T,-]\s*/, "");
  const match = /^(\d{1,2})[:.](\d{2})(?:[:.]\d{2}(?:\.\d+)?)?(?!\d)\s*(am|pm)?/i.exec(value) ?? (compact ? /^(\d{2})(\d{2})(?:\d{2})?$/.exec(value) : null);
  if (!match) return null;
  let hour = Number(match[1]);
  const half = match[3]?.toLowerCase();
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  if (hour > 23 || Number(match[2]) > 59) return null;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

/** "1,500.00", "+1,500.00", "(1,500.00)", "1,500.00 CR" → a number; money out is negative; null = not an amount. */
export function statementAmount(text: string): number | null {
  const value = text.replace(/[\s,฿]|บาท|baht|thb/gi, "").replace(/[−–]/g, "-");
  const match = /^([+-]?)(\()?(\d+(?:\.\d+)?)\)?([+-]|cr|dr)?$/i.exec(value);
  if (!match) return null;
  const amount = Math.round(Number(match[3]) * 100) / 100;
  const out = match[1] === "-" || Boolean(match[2]) || match[4] === "-" || match[4]?.toLowerCase() === "dr";
  return out && amount ? -amount : amount;
}

/** A cell that only says which way the money went. */
export function statementDirection(text: string): "in" | "out" | null {
  const value = text.trim().toLowerCase().replace(/[\s.()]/g, "");
  if (/^(\+|c|cr|credit|deposit|in|x1|เครดิต|เข้า|เงินเข้า|ฝาก|ฝากเงิน|รับ|รับเงิน|รับโอน|รับโอนเงิน|โอนเข้า|เงินโอนเข้า)$/.test(value)) return "in";
  if (/^(-|d|dr|debit|withdrawal|withdraw|out|x2|เดบิต|ออก|เงินออก|ถอน|ถอนเงิน|จ่าย|จ่ายเงิน|โอนเงิน|โอนออก|เงินโอนออก)$/.test(value)) return "out";
  return null;
}

// ---------- header row and columns ----------

type HeaderKind = "amount" | "balance" | "both" | "counterparty" | "date" | "description" | "in" | "kind" | "out" | "reference" | "time";

/** What the name of a column says about it; null = nothing we use. */
function headerKind(text: string): HeaderKind | null {
  const name = text
    .toLowerCase()
    .replace(/[\s()[\]{}.:*"'_/\\-]/g, "")
    // The day a cheque clears is not the day of the transfer.
    .replace(/วันที่มีผล|วันมีผล|effectivedate|effdate|valuedate/, "");
  if (!name || /ผู้รับ|บัญชีรับ|receiver|payee|beneficiary/.test(name)) return null;
  if (/คงเหลือ|balance|outstanding/.test(name)) return /sign/.test(name) ? null : "balance";
  const incoming = /ฝาก|เงินเข้า|เงินรับ|รับเงิน|เครดิต|deposit|credit|paidin|moneyin|^cr$|^(crdr|drcr)$/.test(name);
  const outgoing = /ถอน|เงินออก|เงินจ่าย|จ่ายเงิน|เดบิต|withdraw|debit|paidout|moneyout|^dr$|^(crdr|drcr)$/.test(name);
  if (incoming || outgoing) return incoming && outgoing ? "both" : incoming ? "in" : "out";
  if (/เช็ค|cheque|check/.test(name)) return null;
  if (/อ้างอิง|เลขที่รายการ|หมายเลขรายการ|reference|^ref|transactionid|transactionno|txnid/.test(name)) return "reference";
  if (/วันที่|วันเวลา|วันทำรายการ|^วัน$|date/.test(name)) return "date";
  if (/เวลา|time/.test(name)) return "time";
  if (/จำนวน|ยอดเงิน|มูลค่า|amount/.test(name)) return "amount";
  if (/ผู้โอน|คู่บัญชี|บัญชีต้นทาง|จากบัญชี|counterparty|sender|payer|fromaccount/.test(name)) return "counterparty";
  if (/รายละเอียด|คำอธิบาย|บันทึก|หมายเหตุ|description|detail|particular|narrative|remark|memo|note/.test(name)) return "description";
  if (/รายการ|ธุรกรรม|ประเภท|transaction|type/.test(name)) return "kind";
  return null;
}

const cellOf = (row: string[], index: number | undefined) => (index === undefined ? "" : (row[index] ?? "").trim());

/** The account's name, number and period stand above the table, so the header is not the first row. */
const HEADER_SEARCH_ROWS = 60;

/** Share of the filled cells of a column that pass a test. */
function share(rows: StatementGrid, column: number, test: (text: string) => boolean) {
  const filled = rows.map((row) => cellOf(row, column)).filter(Boolean);
  return filled.length ? filled.filter(test).length / filled.length : 0;
}

/** Finds the header row and guesses what each column holds. */
export function guessStatementLayout(grid: StatementGrid): StatementLayout {
  let headerRow = -1;
  let kinds: Array<HeaderKind | null> = [];
  let best = 0;
  grid.slice(0, HEADER_SEARCH_ROWS).forEach((row, index) => {
    const found = row.map(headerKind);
    const distinct = new Set(found.filter(Boolean));
    const money = distinct.has("in") || distinct.has("both") || distinct.has("amount");
    if (distinct.has("date") && money && distinct.size > best) {
      best = distinct.size;
      headerRow = index;
      kinds = found;
    }
  });

  const rows = grid.slice(headerRow + 1);
  const first = (...wanted: HeaderKind[]) => {
    for (const kind of wanted) {
      const index = kinds.indexOf(kind);
      if (index >= 0) return index;
    }
    return undefined;
  };
  const width = Math.max(0, ...rows.slice(0, 200).map((row) => row.length));
  const every = Array.from({ length: width }, (_, index) => index);
  const isAmount = (text: string) => statementAmount(text) !== null;

  const both = first("both");
  const signed = both !== undefined && share(rows, both, isAmount) > 0.5 ? both : first("amount");
  const amount = first("in") ?? signed;
  const columns: StatementLayout["columns"] = {
    amount,
    counterparty: first("counterparty"),
    date: first("date") ?? every.find((index) => share(rows, index, (text) => statementDate(text) !== null) > 0.6),
    description: first("description", "kind"),
    reference: first("reference"),
    time: first("time"),
  };
  // One column for all amounts and no minus sign anywhere: another column says which way the money went.
  if (first("in") === undefined && signed !== undefined && !rows.some((row) => (statementAmount(cellOf(row, signed)) ?? 0) < 0)) {
    columns.direction = every.find((index) => index !== signed && share(rows, index, (text) => statementDirection(text) !== null) > 0.8);
  }
  return { balance: first("balance"), columns, headerRow };
}

/** The columns to choose from: "C · ฝากเงิน", with the first value below as an example. */
export function statementColumnChoices(grid: StatementGrid, headerRow: number) {
  const rows = grid.slice(headerRow + 1);
  const width = Math.max(0, ...grid.slice(Math.max(headerRow, 0), headerRow + 200).map((row) => row.length));
  return Array.from({ length: width }, (_, index) => {
    const letter = index < 26 ? String.fromCharCode(65 + index) : `A${String.fromCharCode(65 + index - 26)}`;
    const name = headerRow >= 0 ? cellOf(grid[headerRow], index) : "";
    return { index, label: [letter, name].filter(Boolean).join(" · "), sample: rows.map((row) => cellOf(row, index)).find(Boolean) ?? "" };
  }).filter((column) => column.label.length > 2 || column.sample);
}

// ---------- lines ----------

const oneLine = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max) || null;

/** Every row below the header as money that came in, or counted as something else. */
export function readStatement(grid: StatementGrid, { balance, columns, headerRow }: StatementLayout): StatementReading {
  const rows = grid.slice(headerRow + 1);
  // 30/12 or 12/30: a day above 12 anywhere in the column decides it for the whole file.
  const parts = rows.map((row) => /^(\d{1,2})[-/.](\d{1,2})[-/.]/.exec(cellOf(row, columns.date)));
  const monthFirst = parts.some((part) => Number(part?.[2]) > 12) && !parts.some((part) => Number(part?.[1]) > 12);

  const bothWays =
    columns.direction === undefined &&
    headerKind(cellOf(grid[headerRow] ?? [], columns.amount)) !== "in" &&
    !rows.some((row) => (statementAmount(cellOf(row, columns.amount)) ?? 0) < 0);

  const reading: StatementReading = { bothWays, from: null, lines: [], other: 0, to: null, unreadable: 0 };
  const seen = new Map<string, number>();
  for (const row of rows) {
    const date = statementDate(cellOf(row, columns.date), monthFirst);
    if (date) {
      if (!reading.from || date.day < reading.from) reading.from = date.day;
      if (!reading.to || date.day > reading.to) reading.to = date.day;
    }
    const amount = statementAmount(cellOf(row, columns.amount)) ?? 0;
    const direction = columns.direction === undefined ? "in" : statementDirection(cellOf(row, columns.direction));
    if (!(amount > 0) || direction !== "in") {
      if (date) reading.other += 1;
      continue;
    }
    if (!date) {
      reading.unreadable += 1;
      continue;
    }

    const time = statementTime(cellOf(row, columns.time), { compact: true }) ?? statementTime(date.rest);
    const line = {
      counterparty: oneLine(cellOf(row, columns.counterparty), 200),
      description: oneLine(cellOf(row, columns.description), 500),
      reference: oneLine(cellOf(row, columns.reference), 100),
    };
    // Everybody pays the same fee, so two lines that look the same can be two people. The balance
    // after the transfer tells them apart; without it, the second one counts as another transfer.
    const after = statementAmount(cellOf(row, balance));
    const base = [date.day, time ?? "-", amount.toFixed(2), ...(after === null ? [line.description, line.counterparty, line.reference] : [`= ${after.toFixed(2)}`])].join("|").toLowerCase();
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    if (nth > 1 && after !== null) continue;
    reading.lines.push({ ...line, amount, bookedAt: new Date(`${date.day}T${time ?? "00:00"}:00+07:00`).toISOString(), hasTime: time !== null, key: `${base}|${nth}` });
  }

  // Excel writes 00:00 for a date without a time: nobody pays only at midnight.
  if (reading.lines.length > 1 && reading.lines.every((line) => line.key.split("|")[1] === "00:00")) {
    for (const line of reading.lines) line.hasTime = false;
  }
  return reading;
}
