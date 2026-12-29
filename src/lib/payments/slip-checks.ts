// What is known about one slip, as short lines for the person who decides: could the QR be read,
// is this transfer used for the first time, is the money on the bank statement. Pure.

import { formatBaht, formatThaiDate, formatThaiDateTime } from "../display";
import { duplicateWarningText } from "./duplicates";
import type { MatchLine, PaymentMatch } from "./statement-match";
import { type SlipQrState, readVerification, summarizeVerification } from "./verification";

export type SlipCheck = {
  detail?: string;
  /** true = passed, false = look closer, null = cannot be told. */
  ok: boolean | null;
  /** Two or three words for the row in the list, when this is what the reader should know first. */
  short?: string;
  text: string;
};

const qrTexts: Record<SlipQrState, Pick<SlipCheck, "ok" | "short" | "text">> = {
  damaged: { ok: false, short: "QR ผิดปกติ", text: "QR บนสลิปผิดปกติ รูปอาจถูกแก้ไข" },
  error: { ok: null, text: "ยังไม่ได้อ่าน QR ของสลิปนี้" },
  "not-found": { ok: null, text: "ไม่พบ QR ในรูปสลิป" },
  other: { ok: null, text: "QR ในรูปไม่ใช่ QR ของสลิปธนาคาร" },
  payment: { ok: false, short: "ไม่ใช่สลิป", text: "รูปนี้มี QR สำหรับจ่ายเงิน ไม่ใช่สลิปที่โอนแล้ว" },
  pdf: { ok: null, text: "สลิปเป็น PDF อ่าน QR ไม่ได้" },
  read: { ok: true, text: "อ่าน QR บนสลิปได้" },
};

/** "30 ธ.ค. 69 · 10:15 น.", or only the day when the statement gives no time. */
export function statementLineWhen(line: Pick<MatchLine, "bookedAt" | "hasTime">) {
  return line.hasTime ? formatThaiDateTime(line.bookedAt) : formatThaiDate(line.bookedAt);
}

function statementCheck(line: Pick<MatchLine, "amount" | "bookedAt" | "hasTime"> | null, match: PaymentMatch | undefined): SlipCheck {
  if (line) return { detail: statementLineWhen(line), ok: true, text: "ยืนยันกับรายการเดินบัญชีแล้ว" };
  switch (match?.state) {
    case "sure":
      return { detail: `${formatBaht(match.line.amount)} · ${statementLineWhen(match.line)}`, ok: true, short: "พบเงินเข้าแล้ว", text: "พบเงินเข้าที่ตรงกันในรายการเดินบัญชี" };
    case "choose":
      return { ok: false, short: "ต้องเลือกเงินเข้า", text: match.tied ? "มีเงินเข้าหลายรายการที่เข้าได้ ต้องเลือกเอง" : "มีเงินเข้ายอดเดียวกันใกล้เวลาที่โอน แต่ไม่ตรงพอ ต้องเลือกเอง" };
    case "missing":
      return { ok: false, short: "ไม่พบเงินเข้า", text: "ไม่พบในรายการเดินบัญชี" };
    default:
      return { ok: null, text: "ยังไม่ได้นำเข้ารายการเดินบัญชีของช่วงที่โอน" };
  }
}

export function slipChecks({ line, match, reference, verification: raw }: { line: Pick<MatchLine, "amount" | "bookedAt" | "hasTime"> | null; match: PaymentMatch | undefined; reference: string | null; verification: unknown }): SlipCheck[] {
  const verification = readVerification(raw);
  const { auto, duplicates = [], qr } = verification;
  const checks: SlipCheck[] = [
    { ...qrTexts[qr?.state ?? "error"], detail: qr?.state === "read" ? [qr.bank_name, qr.reference && `เลขอ้างอิง ${qr.reference}`].filter(Boolean).join(" · ") : undefined },
    duplicates.length
      ? { detail: duplicates.map(duplicateWarningText).join(" · "), ok: false, short: "สลิปอาจซ้ำ", text: "รูปนี้เคยส่งมาแล้ว" }
      : reference
        ? { ok: true, text: "การโอนครั้งนี้ยังไม่เคยใช้กับรายการอื่น" }
        : { ok: null, text: "ไม่มีเลขอ้างอิงให้เทียบว่าใช้ซ้ำไหม" },
    statementCheck(line, match),
  ];
  // Only for a club that pays for the slip-checking service.
  if (auto && auto.state !== "skipped") {
    const { reasons } = summarizeVerification({ auto });
    const read = [typeof auto.amount === "number" ? `ยอด ${formatBaht(auto.amount)}` : null, auto.receiver?.name && `ผู้รับ ${auto.receiver.name}`, auto.transferred_at && `โอน ${formatThaiDateTime(auto.transferred_at)}`];
    checks.push({
      detail: [...reasons, ...read].filter(Boolean).join(" · ") || undefined,
      ok: auto.state === "passed" ? true : auto.state === "failed" ? false : null,
      short: auto.state === "failed" ? "ต้องตรวจเอง" : undefined,
      text: auto.state === "passed" ? "บริการตรวจสลิปยืนยันแล้ว" : auto.state === "failed" ? "บริการตรวจสลิปไม่ผ่าน" : "บริการตรวจสลิปไม่ตอบ",
    });
  }
  return checks;
}

/** What to say about a slip in the list: the first thing that is wrong, else that the money was found. */
export function slipHeadline(checks: readonly SlipCheck[]): { label: string; tone: "success" | "warning" } | null {
  const wrong = checks.find((check) => check.ok === false && check.short);
  if (wrong?.short) return { label: wrong.short, tone: "warning" };
  const found = checks.find((check) => check.ok && check.short);
  return found?.short ? { label: found.short, tone: "success" } : null;
}
