import type { Hh69ErrorCode } from "./types";

/** Wizard steps: 1 ข้อมูลผู้สมัคร · 2 ข้อกำหนด · 3 เลือกกลุ่มเรียน · 4 ยืนยัน · 5 เสร็จสิ้น */
export type Hh69Step = 1 | 2 | 3 | 4 | 5;

export const hh69FieldLabels: Record<string, string> = {
  emp_id: "รหัสพนักงาน",
  first_name: "ชื่อ",
  last_name: "นามสกุล",
  line_id: "LINE ID",
  member_no: "หมายเลขสมาชิกสมาคมสโมสร",
  nickname: "ชื่อเล่น",
  phone: "เบอร์โทรศัพท์",
};

/**
 * Thai message and the step to send the applicant back to, for every error of the booking
 * (spec §5.2). `detail` is the database detail: a field name for INVALID, the earlier booking
 * refs for DUP, a class group (round) id for FULL / ROUND_CLOSED (the caller replaces {round} with its label).
 */
export function hh69ErrorMessage(code: Hh69ErrorCode, detail?: string): { message: string; step: Hh69Step | "home" } {
  switch (code) {
    case "EMPTY":
      return { message: "ยังไม่ได้เลือกกลุ่มเรียน", step: 3 };
    case "INVALID":
      return { message: `ข้อมูล${hh69FieldLabels[detail ?? ""] ?? ""}ไม่ถูกต้อง`, step: 1 };
    case "NOT_FOUND":
      return { message: "ไม่พบโครงการที่เปิดรับ", step: "home" };
    case "CLOSED":
      return { message: "ยืนยันไม่ได้ เพราะขณะนี้ไม่ได้เปิดรับสมัคร", step: 4 };
    case "TERMS_CHANGED":
      return { message: "ข้อกำหนดเพิ่งถูกแก้ไข กรุณาอ่านและรับทราบอีกครั้ง", step: 2 };
    case "NOT_MEMBER":
      return { message: "รหัสพนักงานและหมายเลขสมาชิกไม่ตรงกับทะเบียนสมาชิกสมาคม", step: 1 };
    case "DUP":
      return {
        message: `รหัสพนักงานนี้ใช้สิทธิ์ครบแล้ว${detail ? ` (${detail})` : ""} ถ้าเพิ่งกดยืนยัน แปลว่าการจองก่อนหน้าสำเร็จแล้ว`,
        step: 1,
      };
    case "ROUND_NOT_FOUND":
    case "ROUND_CLOSED":
      return { message: "กลุ่มเรียนที่เลือกถูกปิดรับแล้ว กรุณาเลือกกลุ่มอื่น", step: 3 };
    case "FULL":
      return { message: "{round} เต็มแล้วระหว่างที่คุณกำลังยืนยัน กรุณาเลือกกลุ่มอื่น", step: 3 };
    case "BOT":
      return { message: "ยืนยันตัวตนไม่ผ่าน กรุณาลองใหม่", step: 4 };
    case "RATE_LIMIT":
      return { message: "ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วกดยืนยันอีกครั้ง", step: 4 };
    case "NETWORK":
      return { message: "ส่งคำขอไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดยืนยันอีกครั้ง", step: 4 };
    default:
      return { message: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง", step: 4 };
  }
}

const knownCodes = new Set<Hh69ErrorCode>([
  "EMPTY", "INVALID", "NOT_FOUND", "CLOSED", "TERMS_CHANGED", "NOT_MEMBER", "DUP", "ROUND_NOT_FOUND", "ROUND_CLOSED", "FULL",
]);

/** Maps a PostgREST error from hh69.book_rounds to a known code (P0001 message) or ERROR. */
export function hh69CodeFromDbError(error: { code?: string | null; message?: string | null } | null | undefined): Hh69ErrorCode {
  if (error?.code === "P0001" && error.message && knownCodes.has(error.message as Hh69ErrorCode)) {
    return error.message as Hh69ErrorCode;
  }
  return "ERROR";
}
