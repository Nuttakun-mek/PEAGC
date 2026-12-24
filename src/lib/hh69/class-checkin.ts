// "เช็กชื่อด้วย QR" for project classes (hh69.class_checkin_token / hh69.check_in_class, migration
// 20261223100000). Pure, so it is unit-tested.
import { hh69BangkokClock } from "./admin";
import { HH69_CHECKIN_MINUTES } from "./session-plan";

/** A scan this long after the start marks the learner สาย instead of มา (same number as hh69.check_in_class). */
export const HH69_QR_LATE_MINUTES = 15;

/** Where the QR leads: the member check-in page with the class's token. */
export function classCheckInPath(token: string) {
  return `/member/check-in?class=${encodeURIComponent(token)}`;
}

/** Tokens are 32 hex characters (gen_random_uuid without dashes). */
export const CLASS_TOKEN = /^[0-9a-f]{32}$/i;

/**
 * Whether the class's QR may be shown now: from `minutes` before the start (the project's check-in
 * time) until the end, and not for a cancelled class. Same rule as hh69.class_checkin_token.
 */
export function classQrOpen(item: { ends_at: string; starts_at: string; status?: string | null }, nowMs: number, minutes: number = HH69_CHECKIN_MINUTES) {
  if (item.status && item.status !== "scheduled") return false;
  const opens = Date.parse(item.starts_at) - minutes * 60_000;
  return nowMs >= opens && nowMs <= Date.parse(item.ends_at);
}

export type ClassCheckInAnswer = {
  checked_in_at?: string;
  ends_at?: string;
  opens_at?: string;
  other_starts_at?: string;
  result: string;
  starts_at?: string;
  status?: string;
  title?: string;
};

export type ClassCheckInView = {
  body: string;
  /** "success": the seat is marked now or was before; "error": nothing changed */
  kind: "error" | "success";
  title: string;
  /** scanning again later may work (too early) */
  tryAgain: boolean;
};

const seatWords: Record<string, string> = { absent: "ขาด", attended: "มา", late: "สาย" };

/** Thai words for the answer of hh69.check_in_class. */
export function classCheckInView(answer: ClassCheckInAnswer): ClassCheckInView {
  const at = (iso: string | undefined) => (iso ? `${hh69BangkokClock(iso)} น.` : "");
  switch (answer.result) {
    case "attended":
      return { body: "ขอให้สนุกกับการเรียน", kind: "success", title: "เช็กชื่อสำเร็จ", tryAgain: false };
    case "late":
      return { body: `สแกนหลังเริ่มคาบเกิน ${HH69_QR_LATE_MINUTES} นาที จึงบันทึกว่ามาสาย ถ้าไม่ถูกต้อง บอกผู้สอนให้แก้`, kind: "success", title: "เช็กชื่อแล้ว (มาสาย)", tryAgain: false };
    case "already":
      return answer.status === "absent"
        ? { body: "ผู้สอนบันทึกว่าคุณขาดเรียนคาบนี้ ถ้าคุณมาเรียน บอกผู้สอนให้แก้", kind: "error", title: "คาบนี้เช็กชื่อไปแล้ว", tryAgain: false }
        : { body: `บันทึกไว้ว่า ${seatWords[answer.status ?? ""] ?? "มา"} ไม่ต้องสแกนอีก`, kind: "success", title: "เช็กชื่อไว้แล้ว", tryAgain: false };
    case "too-early":
      return { body: `เช็กชื่อได้ตั้งแต่ ${at(answer.opens_at)} (คาบเริ่ม ${at(answer.starts_at)})`, kind: "error", title: "ยังไม่ถึงเวลาเช็กชื่อ", tryAgain: true };
    case "ended":
      return { body: "คาบนี้เลิกแล้ว ให้ผู้สอนเช็กชื่อให้", kind: "error", title: "เลยเวลาเช็กชื่อแล้ว", tryAgain: false };
    case "cancelled":
      return { body: "คาบนี้ถูกยกเลิกแล้ว ดูคาบเรียนของคุณในหน้าสมาชิก", kind: "error", title: "คาบนี้ยกเลิกแล้ว", tryAgain: false };
    case "other-class":
      return {
        body: `QR นี้เป็นของคาบ ${at(answer.starts_at)} ส่วนคาบของคุณวันนี้เริ่ม ${at(answer.other_starts_at)} สแกน QR ของคาบนั้น หรือบอกผู้สอน`,
        kind: "error",
        title: "QR นี้เป็นของอีกคาบ",
        tryAgain: false,
      };
    case "not-in-class":
      return { body: "ไม่พบชื่อคุณในคาบนี้ ถ้าคุณย้ายมาเรียนคาบนี้ บอกผู้สอนให้เช็กชื่อให้", kind: "error", title: "คุณไม่ได้อยู่ในคาบนี้", tryAgain: false };
    case "not-linked":
      return {
        body: "บัญชีนี้ยังไม่ได้ผูกกับใบสมัครเรียนของโครงการนี้ บอกผู้สอนให้เช็กชื่อให้ แล้วแจ้งเจ้าหน้าที่ให้ผูกบัญชี",
        kind: "error",
        title: "ยังไม่พบชื่อคุณในโครงการนี้",
        tryAgain: false,
      };
    default:
      return { body: "ให้ผู้สอนเช็กชื่อให้ หรือขอ QR ใหม่จากผู้สอน", kind: "error", title: "QR นี้ใช้เช็กชื่อไม่ได้", tryAgain: false };
  }
}
