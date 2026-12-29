// The top of a member's competition page: where their entry stands, what comes next, and the one
// thing to do now. Pure; the situation itself comes from entrySituation, like on the entrant's page.

import { formatBaht, formatThaiTime } from "@/lib/display";
import type { EntryPaymentState, EntrySituation } from "@/lib/entries/state";
import type { StatusTone } from "@/lib/status";

export type NextStep = { action?: { href: string; label: string }; text: string[]; title: string; tone: StatusTone };

export type StepFacts = {
  /** The player's card is confirmed: nothing left to type or sign. */
  cardVerified: boolean;
  checkedIn: boolean;
  /** The entry's own page, where it is corrected. */
  correctHref: string;
  /** Where to enter again: the form, or the events on the member page. */
  enterHref: string;
  /** The event takes entries now. */
  entryOpen: boolean;
  fee: number;
  /** null until the member may see it. */
  group: { no: number; startHole: number; teeTime: string | null } | null;
  /** Entered on the form: paying has its own section on this page. Otherwise it is done on the member page. */
  onForm: boolean;
  payment: EntryPaymentState;
  /** Place in the waiting list, 1 = next. */
  queuePlace: number | null;
  /** What staff wrote when they sent the entry back or turned it down. */
  reason: string | null;
  refund: "due" | "done" | null;
  /** There is something to announce: a competition or a selection. */
  resultsExpected: boolean;
  scoreHref: string;
  /** Scores can be typed now: by this player, or by the one person named for the group. */
  scoring: "mine" | "named" | null;
  today: boolean;
};

const WAIT = "ตอนนี้ไม่ต้องทำอะไรเพิ่ม ตรวจเสร็จแล้วจะแจ้งเตือนในหน้าสมาชิก";
const REFUND = { done: "ชมรมคืนค่าสมัครแล้ว", due: "ชมรมจะคืนค่าสมัครที่โอนมาแล้ว" };

/** Somebody in one of these may be out on the course. */
const onCourse: EntrySituation[] = ["pay", "pay_again", "slip_review", "draw", "ready", "playing", "awaiting_results"];

const filled = (...parts: (string | false | null | undefined)[]) => parts.filter((part): part is string => Boolean(part));

export function nextStep(situation: EntrySituation, facts: StepFacts): NextStep {
  const { group, onForm, scoreHref } = facts;
  const refund = facts.refund && REFUND[facts.refund];
  const groupText = group ? `ก๊วน ${group.no}${group.teeTime ? ` ออกตัว ${formatThaiTime(group.teeTime)}` : ""}` : "";
  const startText = group ? `เริ่มหลุม ${group.startHole}` : "";

  if (facts.scoring && !facts.cardVerified && onCourse.includes(situation)) {
    // The day after: the phones still take what is missing.
    if (!facts.today) {
      return {
        action: { href: scoreHref, label: "เปิดการ์ด" },
        text: ["ลงสกอร์ให้ครบแล้วยืนยันการ์ดได้ถึงสิ้นวันนี้"],
        title: "แข่งจบแล้ว การ์ดของคุณยังไม่ยืนยัน",
        tone: "warning",
      };
    }
    const where = filled(groupText, startText).join(" · ");
    const unpaid = (situation === "pay" || situation === "pay_again") && "ยังไม่ได้ชำระค่าสมัคร";
    return facts.scoring === "mine"
      ? { action: { href: scoreHref, label: "ลงสกอร์" }, text: filled(where, unpaid), title: "วันนี้ลงสกอร์ได้แล้ว", tone: "success" }
      : {
          action: { href: scoreHref, label: "ดูการ์ดของฉัน" },
          text: filled(where, "จบรอบแล้วตรวจและยืนยันการ์ดของคุณ", unpaid),
          title: "วันนี้แข่ง มีคนในก๊วนลงสกอร์ให้คุณ",
          tone: "success",
        };
  }

  switch (situation) {
    case "event_cancelled":
      return { text: filled(refund), title: "กิจกรรมนี้ยกเลิกแล้ว", tone: "danger" };
    case "rejected":
      return { text: filled(facts.reason && `เหตุผล: ${facts.reason}`, refund), title: "ใบสมัครไม่ผ่านการตรวจ", tone: "danger" };
    case "withdrawn": {
      const again = facts.entryOpen && !refund;
      return {
        action: again ? { href: facts.enterHref, label: "สมัครใหม่" } : undefined,
        text: again ? ["เปลี่ยนใจสมัครใหม่ได้ระหว่างที่ยังเปิดรับสมัคร"] : filled(refund),
        title: "ยกเลิกการสมัครแล้ว",
        tone: "neutral",
      };
    }
    case "returned":
      return {
        action: { href: facts.correctHref, label: "แก้ไขใบสมัคร" },
        text: filled(facts.reason, "แก้แล้วส่งใหม่ ชมรมจะตรวจให้อีกครั้ง"),
        title: "ชมรมขอให้แก้ไขใบสมัคร",
        tone: "warning",
      };
    case "waitlist":
      return {
        text: ["มีที่ว่างเมื่อไร ชมรมจะเลื่อนให้และแจ้งเตือนในหน้าสมาชิก"],
        title: `อยู่ในคิวสำรอง${facts.queuePlace ? ` คิวที่ ${facts.queuePlace}` : ""}`,
        tone: "warning",
      };
    case "pay":
      return {
        action: onForm ? undefined : { href: "/member#todo", label: "ไปแนบสลิป" },
        text: [onForm ? "โอนแล้วแนบสลิปที่หัวข้อชำระเงินด้านล่าง" : "โอนแล้วแนบสลิปที่หน้าสมาชิก"],
        title: `เหลือชำระค่าสมัคร ${formatBaht(facts.fee)}`,
        tone: "warning",
      };
    case "pay_again":
      return {
        action: onForm ? undefined : { href: "/member#todo", label: "แนบสลิปใหม่" },
        text: [onForm ? "แนบสลิปที่ถูกต้องที่หัวข้อชำระเงินด้านล่าง" : "ถ้าโอนแล้วไม่ต้องโอนซ้ำ แนบสลิปที่ถูกต้องที่หน้าสมาชิก"],
        title: "สลิปไม่ผ่านการตรวจ",
        tone: "danger",
      };
    case "review":
      return { text: [WAIT], title: facts.payment === "review" ? "ชมรมกำลังตรวจใบสมัครและยอดเงิน" : "ชมรมกำลังตรวจใบสมัคร", tone: "info" };
    case "slip_review":
      return { text: [WAIT], title: "ได้รับสลิปแล้ว ชมรมกำลังตรวจยอดเงิน", tone: "info" };
    case "draw":
      return facts.today
        ? { text: ["เช็กอินกับเจ้าหน้าที่ แล้วถามก๊วนและเวลาออกตัว"], title: "วันนี้แข่ง", tone: "success" }
        : { text: ["ประกาศก๊วนและเวลาออกตัวแล้วจะแจ้งเตือนในหน้าสมาชิก"], title: "สมัครเรียบร้อย รอจัดก๊วน", tone: "success" };
    case "ready":
      return { text: [`${startText} · เช็กอินกับเจ้าหน้าที่ก่อนออกตัว`], title: `จัดก๊วนแล้ว ${groupText}`, tone: "success" };
    case "playing":
      return { text: [`${startText} · ${facts.checkedIn ? "เช็กอินแล้ว" : "เช็กอินกับเจ้าหน้าที่ก่อนออกตัว"}`], title: `วันนี้แข่ง ${groupText}`, tone: "success" };
    case "awaiting_results":
      return facts.resultsExpected
        ? { text: ["ผลจะขึ้นในหน้านี้เมื่อชมรมประกาศ"], title: facts.cardVerified ? "การ์ดของคุณยืนยันแล้ว รอประกาศผล" : "แข่งจบแล้ว รอประกาศผล", tone: "info" }
        : { text: [], title: "กิจกรรมนี้จบแล้ว", tone: "neutral" };
    case "results":
      return { text: [], title: "ประกาศผลแล้ว", tone: "success" };
    case "no_show":
      return { text: ["ถ้าไม่ถูกต้อง แจ้งเจ้าหน้าที่ชมรม"], title: "บันทึกไว้ว่าไม่ได้มาแข่ง", tone: "neutral" };
    case "over":
      return { text: filled(refund), title: "กิจกรรมนี้จบแล้ว", tone: "neutral" };
  }
}
