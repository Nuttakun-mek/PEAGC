import { describe, expect, it } from "vitest";

import { type MatchLine, type MatchPayment, comparePayer, matchStatement } from "./statement-match";

const bangkok = (text: string) => new Date(`${text.replace(" ", "T")}:00+07:00`).toISOString();
const line = (id: string, at: string, more: Partial<MatchLine> = {}): MatchLine => ({
  amount: 1500,
  bookedAt: bangkok(at.length === 10 ? `${at} 00:00` : at),
  counterparty: null,
  description: null,
  hasTime: at.length > 10,
  id,
  reference: null,
  ...more,
});
const payment = (id: string, at: string | null, more: Partial<MatchPayment> = {}): MatchPayment => ({ amount: 1500, id, payerName: null, reference: null, transferredAt: at && bangkok(at), ...more });
const periods = [{ from: "2026-12-01", importedAt: bangkok("2026-12-31 09:00"), to: "2026-12-30" }];
const match = (lines: MatchLine[], payments: MatchPayment[], covered = periods) => matchStatement({ lines, payments, periods: covered });

describe("comparePayer", () => {
  const compare = (payer: string, description: string, counterparty: string | null = null) => comparePayer(payer, { counterparty, description });

  it("matches the whole first name with the start of the surname", () => {
    expect(compare("ทดสอบ หนึ่งเดียว", "จาก X2222 นาย ทดสอบ หน++")).toBe("match");
    expect(compare("นายทดสอบ หนึ่งเดียว", "โอนเงินจากนายทดสอบ หนึ่งเดียว")).toBe("match");
    expect(compare("น.ส. ทดสอบ หนึ่งเดียว", "", "นางสาวทดสอบ หนึ่งเดียว")).toBe("match");
    expect(compare("Tester Sample", "Transfer from X2222 MR. TESTER SAM")).toBe("match");
  });

  it("sees another person", () => {
    expect(compare("ทดสอบ หนึ่งเดียว", "จาก X2222 นาง ตัวอย่าง สอง++")).toBe("conflict");
    expect(compare("ทดสอบ หนึ่งเดียว", "จาก X2222 นาย ทดสอบ สองคน")).toBe("conflict");
    expect(compare("ทดสอบ หนึ่งเดียว", "", "ตัวอย่าง สองคน")).toBe("conflict");
    expect(compare("Tester Sample", "MISS OTHER PERSON")).toBe("conflict");
    // The end of a longer name is not that name.
    expect(compare("สอบ หนึ่งเดียว", "", "ทดสอบ หนึ่งเดียว")).toBe("conflict");
  });

  it("does not know when the line says too little or uses the other alphabet", () => {
    for (const text of ["", "รับโอนเงิน", "จาก X2222", "MR TESTER SAMPLE", "นาย ทดสอบ", "นาย ทดสอบ ห", "นาย ทด++"]) expect(compare("ทดสอบ หนึ่งเดียว", text), text).toBe("unknown");
    expect(compare("", "นาย ทดสอบ หนึ่ง")).toBe("unknown");
    expect(compare("ทดสอบ", "นาย ทดสอบ หนึ่ง")).toBe("unknown");
  });
});

describe("matchStatement: sure", () => {
  it("pairs by the bank's reference, whatever the time says", () => {
    const { byPayment } = match(
      [line("l1", "2026-12-30 23:58", { reference: "0162-0412-0815-TST01" }), line("l2", "2026-12-30 10:15")],
      [payment("p1", "2026-12-30 10:15", { reference: "016204120815TST01" })],
    );
    expect(byPayment.get("p1")).toMatchObject({ line: { id: "l1" }, reasons: ["reference"], state: "sure" });
  });

  it("finds the reference inside the description, but not a short code", () => {
    const text = "PromptPay 016204120815TST01 รับโอน";
    expect(match([line("l1", "2026-12-28 08:00", { description: text })], [payment("p1", "2026-12-30 10:15", { reference: "016204120815TST01" })]).byPayment.get("p1")).toMatchObject({ state: "sure" });
    expect(match([line("l1", "2026-12-28 08:00", { description: "สาขา 0162" })], [payment("p1", "2026-12-30 10:15", { reference: "0162" })]).byPayment.get("p1")).toMatchObject({ state: "missing" });
  });

  it("pairs by amount and a time within three minutes, and says when the name agrees too", () => {
    const { byPayment, leftover } = match(
      [line("l1", "2026-12-30 10:16", { description: "นาย ทดสอบ หน++" }), line("l2", "2026-12-30 11:00")],
      [payment("p1", "2026-12-30 10:15", { payerName: "ทดสอบ หนึ่ง" }), payment("p2", "2026-12-30 10:58")],
    );
    expect(byPayment.get("p1")).toMatchObject({ line: { id: "l1" }, reasons: ["time", "name"], state: "sure" });
    expect(byPayment.get("p2")).toMatchObject({ line: { id: "l2" }, reasons: ["time"], state: "sure" });
    expect(leftover).toEqual([]);
  });

  it("pairs by day and name when the statement gives no time", () => {
    const { byPayment } = match(
      [line("l1", "2026-12-30", { counterparty: "ทดสอบ หนึ่ง" }), line("l2", "2026-12-30", { counterparty: "ตัวอย่าง สอง" })],
      [payment("p1", "2026-12-30 22:10", { payerName: "นาย ทดสอบ หนึ่ง" }), payment("p2", "2026-12-30 07:00", { payerName: "ตัวอย่าง สอง" })],
    );
    expect(byPayment.get("p1")).toMatchObject({ line: { id: "l1" }, reasons: ["name"], state: "sure" });
    expect(byPayment.get("p2")).toMatchObject({ line: { id: "l2" }, state: "sure" });
  });

  it("needs the same amount, to the satang", () => {
    expect(match([line("l1", "2026-12-30 10:15", { amount: 1499.99 })], [payment("p1", "2026-12-30 10:15")]).byPayment.get("p1")).toMatchObject({ state: "missing" });
    expect(match([line("l1", "2026-12-30 10:15", { amount: 0.1 + 0.2 })], [payment("p1", "2026-12-30 10:15", { amount: 0.3 })]).byPayment.get("p1")).toMatchObject({ state: "sure" });
  });
});

describe("matchStatement: never guesses", () => {
  it("two transfers fit one slip", () => {
    const { byPayment, leftover } = match([line("l1", "2026-12-30 10:15"), line("l2", "2026-12-30 10:16")], [payment("p1", "2026-12-30 10:15")]);
    expect(byPayment.get("p1")).toMatchObject({ lines: [{ id: "l1" }, { id: "l2" }], state: "choose", tied: true });
    expect(leftover).toHaveLength(2);
  });

  it("one transfer fits two slips", () => {
    const { byPayment } = match([line("l1", "2026-12-30 10:15")], [payment("p1", "2026-12-30 10:15"), payment("p2", "2026-12-30 10:16")]);
    for (const id of ["p1", "p2"]) expect(byPayment.get(id)).toMatchObject({ lines: [{ id: "l1" }], state: "choose", tied: true });
  });

  it("does not work out a pair by elimination", () => {
    // p1 can only be l1, so p2 "must" be l2: only true when p1's slip is genuine.
    const { byPayment } = match([line("l1", "2026-12-30 10:15"), line("l2", "2026-12-30 10:19")], [payment("p1", "2026-12-30 10:13"), payment("p2", "2026-12-30 10:17")]);
    expect(byPayment.get("p1")).toMatchObject({ state: "choose" });
    expect(byPayment.get("p2")).toMatchObject({ lines: [{ id: "l1" }, { id: "l2" }], state: "choose", tied: true });
  });

  it("lets a name rule out the other transfer of the same minute", () => {
    const { byPayment } = match(
      [line("l1", "2026-12-30 10:15", { description: "นาย ทดสอบ หน++" }), line("l2", "2026-12-30 10:15", { description: "นาง ตัวอย่าง สอ++" })],
      [payment("p1", "2026-12-30 10:15", { payerName: "ทดสอบ หนึ่ง" })],
    );
    expect(byPayment.get("p1")).toMatchObject({ line: { id: "l1" }, state: "sure" });
  });

  it("shows a transfer of the right time but another person, and does not call it sure", () => {
    const { byPayment } = match([line("l1", "2026-12-30 10:15", { description: "นาง ตัวอย่าง สอ++" })], [payment("p1", "2026-12-30 10:15", { payerName: "ทดสอบ หนึ่ง" })]);
    expect(byPayment.get("p1")).toMatchObject({ lines: [{ id: "l1" }], state: "choose", tied: false });
  });

  it("does not call another reference of the same kind sure", () => {
    const { byPayment } = match([line("l1", "2026-12-30 10:15", { reference: "016204120815TST02" })], [payment("p1", "2026-12-30 10:15", { reference: "016204120815TST01" })]);
    expect(byPayment.get("p1")).toMatchObject({ state: "choose", tied: false });
  });

  it("does not trust the day alone when the statement gives no time", () => {
    const { byPayment } = match([line("l1", "2026-12-30", { description: "รับโอนเงิน" })], [payment("p1", "2026-12-30 10:15", { payerName: "ทดสอบ หนึ่ง" })]);
    expect(byPayment.get("p1")).toMatchObject({ lines: [{ id: "l1" }], state: "choose", tied: false });
  });

  it("offers at most five transfers of the same amount, the nearest first", () => {
    const lines = ["08:00", "12:00", "10:00", "09:00", "20:00", "11:00", "15:00"].map((at, index) => line(`l${index}`, `2026-12-30 ${at}`));
    const found = match([...lines, line("far", "2026-12-20 10:15")], [payment("p1", "2026-12-30 10:15")]).byPayment.get("p1");
    expect(found).toMatchObject({ state: "choose", tied: false });
    expect(found?.state === "choose" && found.lines.map((item) => item.id)).toEqual(["l2", "l5", "l3", "l1", "l0"]);
  });

  it("does not offer a transfer that surely belongs to somebody else", () => {
    const { byPayment } = match([line("l1", "2026-12-30 10:15")], [payment("p1", "2026-12-30 10:15"), payment("p2", "2026-12-30 14:00")]);
    expect(byPayment.get("p1")).toMatchObject({ state: "sure" });
    expect(byPayment.get("p2")).toMatchObject({ state: "missing" });
  });
});

describe("matchStatement: not on the statement", () => {
  it("tells money that did not come from days that were not imported", () => {
    const { byPayment } = match([], [payment("in", "2026-12-15 10:00"), payment("before", "2026-11-30 10:00"), payment("after", "2026-12-31 10:00")]);
    expect(byPayment.get("in")).toEqual({ state: "missing" });
    expect(byPayment.get("before")).toEqual({ state: "not-covered" });
    expect(byPayment.get("after")).toEqual({ state: "not-covered" });
  });

  it("knows that a file from noon says nothing about the afternoon", () => {
    const noon = [{ from: "2026-12-30", importedAt: bangkok("2026-12-30 12:00"), to: "2026-12-30" }];
    const { byPayment } = match([], [payment("morning", "2026-12-30 10:00"), payment("afternoon", "2026-12-30 15:00")], noon);
    expect(byPayment.get("morning")).toEqual({ state: "missing" });
    expect(byPayment.get("afternoon")).toEqual({ state: "not-covered" });
  });

  it("copes with a payment without a time", () => {
    expect(match([line("l1", "2026-12-30 10:15")], [payment("p1", null)]).byPayment.get("p1")).toEqual({ state: "missing" });
    expect(match([line("l1", "2026-12-30 10:15")], [payment("p1", null)], []).byPayment.get("p1")).toEqual({ state: "not-covered" });
  });
});
