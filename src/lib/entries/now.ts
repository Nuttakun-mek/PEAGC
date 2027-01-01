// The one card on the entrant's page that says where the entry stands and what to do next.
// What happens with the money is told by the payment section under it, so it is not repeated here.

import { formatBaht } from "@/lib/display";
import type { StatusTone } from "@/lib/status";

import type { EntryPaymentState, EntrySituation } from "./state";

export type EntryNow = { body: string; title: string; tone: StatusTone };

export function entryNow(
  situation: EntrySituation,
  entry: { cardVerified: boolean; checkedIn: boolean; fee: number; payment: EntryPaymentState; queuePlace: number | null; ref: string },
): EntryNow {
  const contact = `ติดต่อเจ้าหน้าที่ชมรม แจ้งเลขที่ใบสมัคร ${entry.ref}`;
  switch (situation) {
    case "event_cancelled":
      return { body: "ไม่มีการแข่งขันตามกำหนดนี้แล้ว ติดตามประกาศจากชมรม", title: "กิจกรรมนี้ยกเลิกแล้ว", tone: "danger" };
    case "rejected":
      return { body: `ถ้ามีข้อสงสัย ${contact}`, title: "ชมรมไม่รับใบสมัครนี้", tone: "danger" };
    case "withdrawn":
      return { body: "ใบสมัครนี้ไม่มีผลแล้ว", title: "ใบสมัครนี้ยกเลิกแล้ว", tone: "neutral" };
    case "returned":
      return { body: "เจ้าหน้าที่ส่งใบสมัครกลับมาให้แก้ไข แก้ด้านล่างแล้วกดส่งอีกครั้ง", title: "แก้ไขใบสมัคร แล้วส่งอีกครั้ง", tone: "warning" };
    case "waitlist":
      return {
        body: "ที่นั่งเต็มแล้ว ถ้ามีคนถอน ชมรมจะเลื่อนให้ตามลำดับ แล้วหน้านี้จะบอกว่าต้องทำอะไรต่อ",
        title: entry.queuePlace ? `คิวสำรอง ลำดับที่ ${entry.queuePlace}` : "อยู่ในคิวสำรอง",
        tone: "warning",
      };
    case "pay":
      return { body: "โอนเงินแล้วแนบสลิปที่หัวข้อชำระเงินด้านล่าง ถ้าโอนไปแล้ว ไม่ต้องโอนซ้ำ แนบสลิปเดิมได้เลย", title: `ชำระค่าสมัคร ${formatBaht(entry.fee)}`, tone: "warning" };
    case "pay_again":
      return { body: "ดูเหตุผลและแนบสลิปใหม่ที่หัวข้อชำระเงินด้านล่าง", title: "สลิปไม่ผ่านการตรวจ แนบใหม่", tone: "danger" };
    case "review":
      return {
        body: `ชมรมกำลังตรวจสิทธิ์${entry.payment === "review" ? "และยอดเงิน" : ""} ตอนนี้ไม่ต้องทำอะไร ผลจะขึ้นที่หน้านี้`,
        title: "รอชมรมตรวจใบสมัคร",
        tone: "info",
      };
    case "slip_review":
      return { body: "ใบสมัครผ่านแล้ว เหรัญญิกกำลังตรวจยอดเงิน ตอนนี้ไม่ต้องทำอะไร ผลจะขึ้นที่หน้านี้", title: "รอตรวจสลิป", tone: "info" };
    case "draw":
      return { body: "เมื่อชมรมจัดก๊วนเสร็จ หน้านี้จะบอกก๊วน เวลาออกตัว และเพื่อนร่วมก๊วน", title: "สมัครเรียบร้อย รอจัดก๊วน", tone: "success" };
    case "ready":
      return { body: "ดูก๊วนและเวลาด้านล่าง วันแข่งขันเช็กอินกับเจ้าหน้าที่ก่อนออกตัว", title: "ก๊วนและเวลาออกตัวออกแล้ว", tone: "success" };
    case "playing":
      return {
        body: entry.checkedIn ? "เช็กอินแล้ว กรอกสกอร์ทุกหลุมที่หัวข้อการ์ดสกอร์ด้านล่าง ถ้ายังไม่เห็นหัวข้อนี้ ถามเจ้าหน้าที่ที่สนาม" : `เช็กอินกับเจ้าหน้าที่ก่อนออกตัว แจ้งเลขที่ใบสมัคร ${entry.ref}`,
        title: "วันนี้แข่งขัน",
        tone: "success",
      };
    case "awaiting_results":
      return { body: `${entry.cardVerified ? "สกอร์ของคุณยืนยันครบแล้ว " : ""}ผลจะขึ้นที่หน้านี้เมื่อชมรมประกาศ`, title: "รอประกาศผล", tone: "info" };
    case "results":
      return { body: "ดูผลและสกอร์ของคุณด้านล่าง", title: "ประกาศผลแล้ว", tone: "success" };
    case "no_show":
      return { body: `ชมรมบันทึกว่าคุณไม่ได้มาในวันแข่งขัน ถ้าไม่ถูกต้อง ${contact}`, title: "ไม่ได้เข้าแข่งขัน", tone: "neutral" };
    case "over":
      return { body: "ใบสมัครนี้ไม่ได้เข้าแข่งขัน", title: "การแข่งขันนี้ผ่านไปแล้ว", tone: "neutral" };
  }
}
