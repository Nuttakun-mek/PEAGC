import type { BannerTone } from "@/components/status-banner";
import { dbFailureMessages } from "@/lib/supabase/errors";

/** The sentence for every ?status= of the results page, and for what a form there answers in place. */
export const resultsMessages: Record<string, string> = {
  ...dbFailureMessages,
  "prize-deleted": "ลบรางวัลแล้ว",
  "prize-duplicate": "มีรางวัลประเภทและอันดับนี้แล้ว เปลี่ยนอันดับ หรือลบรางวัลเดิมก่อน",
  "prize-failed": "บันทึกรางวัลไม่สำเร็จ ลองอีกครั้ง",
  "prize-invalid": "ประเภทรางวัลไม่ถูกต้อง",
  "prize-no-competition": "ตั้งกติกาการแข่งขันในหน้าสกอร์ก่อน",
  "prize-no-flight": "ใส่ไฟลท์หรือประเภทของรางวัลชนะเลิศไฟลท์",
  "prize-no-winner": "เลือกผู้เล่นหรือพิมพ์ชื่อคนที่ได้รางวัล",
  "prize-nothing-verified": "ยังไม่มีการ์ดที่ยืนยันแล้ว จึงยังเติมผู้ชนะไม่ได้",
  "prize-saved": "บันทึกรางวัลแล้ว",
  "prize-winner-mismatch": "ผู้ได้รางวัลไม่ได้อยู่ในกิจกรรมนี้",
  "prizes-suggested": "เติมผู้ชนะจากตารางคะแนนแล้ว",
  "selection-closed": "ปิดการคัดเลือกแล้ว รายชื่อที่บันทึกไว้ยังอยู่ เปิดใหม่ได้ทุกเมื่อ",
  "selection-failed": "บันทึกผลคัดเลือกไม่สำเร็จ ลองอีกครั้ง",
  "selection-hidden": "ซ่อนผลคัดเลือกแล้ว หน้าผลและหน้าผู้สมัครไม่แสดงรายชื่อ",
  "selection-nobody": "ยังไม่มีตัวจริง เลือกตัวจริงอย่างน้อย 1 คนแล้วบันทึกก่อนประกาศ",
  "selection-not-allowed": "บันทึกไม่ได้ บัญชีนี้ไม่มีสิทธิ์คัดเลือก หรือกิจกรรมถูกเก็บไปแล้ว",
  "selection-note-long": "หมายเหตุยาวเกินไป ย่อให้ไม่เกิน 200 ตัวอักษร",
  "selection-opened": "เปิดการคัดเลือกแล้ว ตรวจรายชื่อด้านล่าง แล้วบันทึก",
  "selection-places-invalid": "จำนวนคนต้องเป็นตัวเลข 0-999",
  "selection-places-none": "ใส่จำนวนตัวจริงอย่างน้อย 1 คน",
  "selection-places-saved": "บันทึกจำนวนที่คัดแล้ว",
  "selection-published": "ประกาศผลคัดเลือกแล้ว ส่งลิงก์หน้าผลเข้ากลุ่มได้เลย",
  "selection-saved": "บันทึกผลคัดเลือกแล้ว ยังไม่ประกาศ",
  "selection-told": "แจ้งสมาชิกที่ผลเปลี่ยนแล้ว",
  "selection-told-nobody": "ไม่มีสมาชิกที่ผลเปลี่ยน จึงไม่ได้ส่งแจ้งเตือนเพิ่ม",
  "selection-unchanged": "ไม่มีอะไรเปลี่ยนจากที่บันทึกไว้",
  "selection-updated": "บันทึกแล้ว หน้าผลที่ประกาศไว้เปลี่ยนตามทันที",
  "text-corrupted": "ข้อความภาษาไทยเสียหาย (แสดงเป็น ???) พิมพ์ใหม่ก่อนบันทึก",
};

/** Only where the words of the key would give another colour (toneForStatus). */
export const resultsTones: Record<string, BannerTone> = {
  "prize-no-competition": "error",
  "prize-nothing-verified": "warning",
  "prizes-suggested": "success",
  "selection-closed": "success",
  "selection-hidden": "success",
  "selection-nobody": "error",
  "selection-not-allowed": "error",
  "selection-published": "success",
  "selection-told": "success",
  "selection-unchanged": "info",
};
