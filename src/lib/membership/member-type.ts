import type { DbErrorKind } from "@/lib/supabase/errors";

/**
 * The two member types: สมาชิกทั่วไป and ผู้สอน (member_types.is_instructor). Moving a member into
 * or out of "ผู้สอน" goes through public.set_member_type (migration 20261222170000), which also
 * opens or closes /coach, gives the PEAGC-TP/GI number and hands over the classes ahead.
 */
export type MemberType = { id: string; is_instructor: boolean; name: string };

/** What an instructor still has ahead (public.member_teaching_load). */
export type TeachingLoad = { classes: number; groups: number; programs: number; slots: number };

/** Select value for "nobody yet" when an instructor's classes are handed over. */
export const NO_REPLACEMENT = "none";

export const generalType = (types: MemberType[]) => types.find((type) => !type.is_instructor) ?? null;
export const instructorType = (types: MemberType[]) => types.find((type) => type.is_instructor) ?? null;

export function parseTeachingLoad(value: unknown): TeachingLoad | null {
  if (!value || typeof value !== "object") return null;
  const read = (key: keyof TeachingLoad) => Number((value as Record<string, unknown>)[key]) || 0;
  return { classes: read("classes"), groups: read("groups"), programs: read("programs"), slots: read("slots") };
}

/** "15 กลุ่ม · 148 คาบ"; null = nothing to hand over. */
export function teachingLoadText(load: TeachingLoad | null | undefined) {
  if (!load) return null;
  const parts = [
    load.groups ? `${load.groups} กลุ่ม` : null,
    load.classes ? `${load.classes} คาบ` : null,
    load.slots ? `${load.slots} รอบของชมรม` : null,
    load.programs ? `${load.programs} คอร์ส` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Answers of set_member_type, plus our own. */
const typeProblems: Record<string, string> = {
  forbidden: "บัญชีนี้ไม่มีสิทธิ์เปลี่ยนประเภทสมาชิก",
  "has-classes": "ผู้สอนคนนี้ยังมีกลุ่มหรือคาบที่ต้องสอน เลือกผู้สอนแทนก่อน",
  "no-login": "สมาชิกยังไม่มีบัญชีเข้าสู่ระบบ ให้สมัครสมาชิกด้วยบัญชีของตัวเองก่อน",
  "not-active": "ตั้งเป็นผู้สอนได้เมื่อสมาชิกมีสถานะใช้งาน",
  "not-found": "ไม่พบสมาชิกคนนี้",
  outdated: "ฐานข้อมูลยังไม่ได้อัปเดต แจ้งผู้ดูแลระบบ",
  "replacement-not-found": "ผู้สอนแทนที่เลือกไม่ได้สอนอยู่แล้ว เลือกคนใหม่",
  "type-not-found": "ไม่พบประเภทสมาชิกที่เลือก",
};

export function memberTypeProblem(reason: string) {
  return typeProblems[reason] ?? "ระบบขัดข้อง ลองบันทึกอีกครั้ง";
}

/** null = the type is as asked; otherwise a reason for memberTypeProblem. */
export function memberTypeFailure(answer: unknown, errorKind: DbErrorKind | null): string | null {
  if (errorKind) return errorKind === "schema-outdated" ? "outdated" : errorKind === "permission" ? "forbidden" : "failed";
  if (answer === "changed") return null;
  return typeof answer === "string" && answer in typeProblems ? answer : "failed";
}
