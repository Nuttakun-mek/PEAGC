// The small QR every Thai banking app prints on a transfer slip (pure, no picture reading here).
//
// It names the transaction at the sending bank: which bank, and that bank's reference. It does NOT
// contain the amount, the names or the accounts. So it proves two things only: the same transfer
// cannot be handed in twice, and anybody can scan it with a banking app to see the real one.
//
//   0041 0006000001 0103004 0220<reference> 5102TH 9104<CRC>
//   tag 00 = nested: 00 "000001" (kind), 01 sending bank (3 digits), 02 reference
//   tag 51 = country, tag 91 = CRC-16/CCITT-FALSE over everything before the CRC value
//
// TrueMoney prints another layout (nested 00 "01", 01 "01", 02 kind of transfer, 03 reference,
// 04 date) with a lowercase CRC and no country.

import { crc16 } from "../promptpay";

export type SlipQr =
  /** `bankCode` is null for a wallet. */
  | { bankCode: string | null; bankName: string; kind: "slip"; payload: string; reference: string }
  /** The QR one scans in order to pay (PromptPay or a shop's), not the one on a slip. */
  | { kind: "payment" }
  /** Built like a slip QR but its checksum does not fit its content: no bank prints that. */
  | { kind: "damaged" }
  | { kind: "other" };

/** Codes of the Thai clearing system. Unknown codes are shown as a number, never refused. */
const bankNames: Record<string, string> = {
  "002": "ธนาคารกรุงเทพ",
  "004": "ธนาคารกสิกรไทย",
  "006": "ธนาคารกรุงไทย",
  "011": "ธนาคารทหารไทยธนชาต",
  "014": "ธนาคารไทยพาณิชย์",
  "017": "ธนาคารซิตี้แบงก์",
  "018": "ธนาคารซูมิโตโม มิตซุย",
  "020": "ธนาคารสแตนดาร์ดชาร์เตอร์ด",
  "022": "ธนาคารซีไอเอ็มบีไทย",
  "024": "ธนาคารยูโอบี",
  "025": "ธนาคารกรุงศรีอยุธยา",
  "030": "ธนาคารออมสิน",
  "031": "ธนาคารเอชเอสบีซี",
  "032": "ธนาคารดอยซ์แบงก์",
  "033": "ธนาคารอาคารสงเคราะห์",
  "034": "ธนาคารเพื่อการเกษตรและสหกรณ์การเกษตร",
  "035": "ธนาคารเพื่อการส่งออกและนำเข้าแห่งประเทศไทย",
  "039": "ธนาคารมิซูโฮ",
  "045": "ธนาคารบีเอ็นพี พารีบาส์",
  "052": "ธนาคารแห่งประเทศจีน (ไทย)",
  "065": "ธนาคารธนชาต",
  "066": "ธนาคารอิสลามแห่งประเทศไทย",
  "067": "ธนาคารทิสโก้",
  "069": "ธนาคารเกียรตินาคินภัทร",
  "070": "ธนาคารไอซีบีซี (ไทย)",
  "071": "ธนาคารไทยเครดิต",
  "073": "ธนาคารแลนด์ แอนด์ เฮ้าส์",
  "098": "ธนาคารพัฒนาวิสาหกิจขนาดกลางและขนาดย่อม",
};

const TRUEMONEY = "ทรูมันนี่ วอลเล็ท";
/** Banks use up to about 25 characters; longer ones are still kept, nonsense is not. */
const referencePattern = /^[0-9A-Za-z._/-]{4,64}$/;
/** Longest text looked at. A slip QR is about 60 characters. */
const MAX_LENGTH = 512;

export function slipBankName(code: string | null | undefined) {
  const digits = (code ?? "").trim();
  if (!digits) return null;
  return bankNames[digits] ?? `ธนาคารรหัส ${digits}`;
}

type TlvField = { end: number; start: number; tag: string; value: string };

/** "00" + "02" + "ab" ... → fields; null unless the text is made of whole fields from start to end. */
export function parseTlv(text: string): TlvField[] | null {
  const fields: TlvField[] = [];
  let index = 0;
  while (index < text.length) {
    const head = text.slice(index, index + 4);
    if (!/^[0-9]{4}$/.test(head)) return null;
    const start = index + 4;
    const end = start + Number(head.slice(2));
    if (end > text.length) return null;
    fields.push({ end, start, tag: head.slice(0, 2), value: text.slice(start, end) });
    index = end;
  }
  return fields.length ? fields : null;
}

const valueOf = (fields: readonly TlvField[] | null, tag: string) => fields?.find((field) => field.tag === tag)?.value ?? null;

/** Bank layout, or TrueMoney's; null when the nested part of tag 00 is neither. */
function readTransaction(nested: readonly TlvField[] | null): { bankCode: string | null; bankName: string; reference: string } | null {
  const kind = valueOf(nested, "00");
  if (kind === "000001") {
    const bankCode = valueOf(nested, "01") ?? "";
    const reference = (valueOf(nested, "02") ?? "").trim();
    if (!/^\d{3}$/.test(bankCode) || !referencePattern.test(reference)) return null;
    return { bankCode, bankName: slipBankName(bankCode) as string, reference };
  }
  if (kind === "01" && valueOf(nested, "01") === "01") {
    const reference = (valueOf(nested, "03") ?? "").trim();
    return referencePattern.test(reference) ? { bankCode: null, bankName: TRUEMONEY, reference } : null;
  }
  return null;
}

/** What the text of a QR found on a slip is. Never throws, whatever the text. */
export function parseSlipQr(raw: string): SlipQr {
  const payload = raw.trim();
  if (!payload || payload.length > MAX_LENGTH) return { kind: "other" };
  const fields = parseTlv(payload);

  // EMV payment QR: tag 00 holds the version "01". Some shops' codes are not clean TLV after that.
  if (payload.startsWith("000201")) return { kind: "payment" };
  if (!fields) return { kind: "other" };

  const transaction = readTransaction(parseTlv(valueOf(fields, "00") ?? ""));
  if (!transaction) return { kind: "other" };

  const crc = fields.at(-1);
  if (crc?.tag !== "91" || crc.value.length !== 4) return { kind: "damaged" };
  if (crc.value.toUpperCase() !== crc16(payload.slice(0, crc.start))) return { kind: "damaged" };
  return { ...transaction, kind: "slip", payload };
}
