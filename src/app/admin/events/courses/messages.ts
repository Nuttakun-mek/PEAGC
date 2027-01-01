import { dbFailureMessages } from "@/lib/supabase/errors";

/** The sentence for every ?status= of the courses page, and for what the tee form answers in place. */
export const courseMessages: Record<string, string> = {
  ...dbFailureMessages,
  "course-archived": "เก็บสนามแล้ว ไม่แสดงในตัวเลือกกิจกรรม",
  "course-created": "เพิ่มสนามแล้ว เพิ่มทีของสนามต่อได้เลย",
  "course-failed": "บันทึกสนามไม่สำเร็จ",
  "course-restored": "นำสนามกลับมาแล้ว",
  "course-saved": "บันทึกสนามแล้ว",
  "missing-name": "กรอกชื่อสนามก่อนบันทึก",
  "tee-archived": "ลบทีออกจากรายการแล้ว กิจกรรมเดิมยังใช้ข้อมูลเดิม",
  "tee-created": "เพิ่มทีแล้ว",
  "tee-duplicate": "สนามนี้มีทีชื่อนี้แล้ว ตั้งชื่ออื่น หรือแก้ทีเดิม",
  "tee-failed": "บันทึกทีไม่สำเร็จ ลองอีกครั้ง",
  "tee-saved": "บันทึกทีแล้ว",
  "text-corrupted": "ข้อความภาษาไทยเสียหาย (แสดงเป็น ???) พิมพ์ใหม่ก่อนบันทึก",
};
