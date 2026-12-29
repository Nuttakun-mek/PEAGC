import { describe, expect, it } from "vitest";

import { crc16, promptPayPayload } from "../promptpay";
import { parseSlipQr, parseTlv, slipBankName } from "./slip-qr";

// All references here are invented.
const field = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, "0")}${value}`;

function bankSlip({ bank = "004", country = true, kind = "000001", reference = "016363TEST0001234567" } = {}) {
  const body = `${field("00", field("00", kind) + field("01", bank) + field("02", reference))}${country ? field("51", "TH") : ""}9104`;
  return `${body}${crc16(body)}`;
}

function trueMoneySlip({ crc = (value: string) => value.toLowerCase(), id = "50001234567890" } = {}) {
  const body = `${field("00", field("00", "01") + field("01", "01") + field("02", "P2P") + field("03", id) + field("04", "30122026"))}9104`;
  return `${body}${crc(crc16(body))}`;
}

describe("parseTlv", () => {
  it("splits whole fields and remembers where each value stands", () => {
    expect(parseTlv("0002015102TH")).toEqual([
      { end: 6, start: 4, tag: "00", value: "01" },
      { end: 12, start: 10, tag: "51", value: "TH" },
    ]);
  });

  it("gives null for text that is not made of whole fields", () => {
    for (const text of ["", "0", "0002", "00020", "000501", "https://example.org", "00020151", "ก0020"]) expect(parseTlv(text)).toBeNull();
  });

  it("reads a field with an empty value", () => {
    expect(parseTlv("0000")).toEqual([{ end: 4, start: 4, tag: "00", value: "" }]);
  });
});

describe("parseSlipQr: bank slips", () => {
  it("reads the sending bank and the transaction reference", () => {
    const payload = bankSlip();
    expect(payload.startsWith("0041000600000101030040220")).toBe(true);
    expect(parseSlipQr(payload)).toEqual({
      bankCode: "004",
      bankName: "ธนาคารกสิกรไทย",
      kind: "slip",
      payload,
      reference: "016363TEST0001234567",
    });
  });

  it("takes references of any length up to 25 and beyond, with letters", () => {
    for (const reference of ["A1b2C3", "2026123012345678901234567", "x".repeat(40)]) {
      expect(parseSlipQr(bankSlip({ reference }))).toMatchObject({ kind: "slip", reference });
    }
  });

  it("accepts the checksum in lower case and white space around the text", () => {
    const payload = bankSlip({ reference: "REFabc0001" });
    const lower = `${payload.slice(0, -4)}${payload.slice(-4).toLowerCase()}`;
    expect(parseSlipQr(lower)).toMatchObject({ kind: "slip", reference: "REFabc0001" });
    expect(parseSlipQr(`  ${payload}\n`)).toMatchObject({ kind: "slip", payload });
  });

  it("still reads a slip without the country field", () => {
    expect(parseSlipQr(bankSlip({ country: false }))).toMatchObject({ kind: "slip" });
  });

  it("shows a bank it does not know by its number", () => {
    expect(parseSlipQr(bankSlip({ bank: "999" }))).toMatchObject({ bankCode: "999", bankName: "ธนาคารรหัส 999", kind: "slip" });
  });

  it("does not trust a changed reference: the checksum no longer fits", () => {
    const payload = bankSlip({ reference: "REF0000001" });
    expect(parseSlipQr(payload.replace("REF0000001", "REF0000002"))).toEqual({ kind: "damaged" });
    expect(parseSlipQr(payload.slice(0, -8))).toEqual({ kind: "damaged" });
  });
});

describe("parseSlipQr: TrueMoney", () => {
  it("reads its own layout, with the checksum in either case", () => {
    for (const payload of [trueMoneySlip(), trueMoneySlip({ crc: (value) => value })]) {
      expect(parseSlipQr(payload)).toEqual({ bankCode: null, bankName: "ทรูมันนี่ วอลเล็ท", kind: "slip", payload, reference: "50001234567890" });
    }
  });
});

describe("parseSlipQr: everything else", () => {
  it("tells a QR to pay with from a slip QR", () => {
    expect(parseSlipQr(promptPayPayload("0800000000"))).toEqual({ kind: "payment" });
    expect(parseSlipQr(promptPayPayload("0800000000", 1500))).toEqual({ kind: "payment" });
    expect(parseSlipQr("000201010211")).toEqual({ kind: "payment" });
  });

  it("never throws, whatever is in the QR", () => {
    const strange = [
      "",
      "   ",
      "https://example.org/promo?x=1",
      "00",
      "0041",
      "9999999999",
      "0004000001",
      bankSlip({ kind: "000009" }),
      bankSlip({ bank: "4" }),
      bankSlip({ bank: "abc" }),
      bankSlip({ reference: "a" }),
      bankSlip({ reference: "มีภาษาไทย" }),
      "0".repeat(3000),
      "\u0000\u0001\uFFFF",
      "{\"json\": true}",
    ];
    for (const text of strange) expect(parseSlipQr(text)).toEqual({ kind: "other" });
  });
});

describe("slipBankName", () => {
  it("names the banks as the payment settings do", () => {
    expect(slipBankName("014")).toBe("ธนาคารไทยพาณิชย์");
    expect(slipBankName("006")).toBe("ธนาคารกรุงไทย");
    expect(slipBankName(null)).toBeNull();
  });
});
