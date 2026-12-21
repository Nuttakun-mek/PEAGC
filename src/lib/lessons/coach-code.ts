import type { DbErrorKind } from "@/lib/supabase/errors";

/**
 * Instructor codes such as PEAGC-TP01 (migration 20261222090000): the club's prefix, the letters of
 * the instructor's type and a running number per type. The database builds the code people see
 * (view lesson_coach_codes) and hands out the numbers (set_lesson_coach_code); this file mirrors
 * its rules for the hints and checks around the forms.
 */

export type CoachType = { code: string; id: string; name: string };
export type CoachCodeRow = { code: string; code_no: number; coach_id: string; type_id: string };
export type CoachCodeBook = {
  prefix: string;
  /** every instructor with a code, archived ones too: they keep their number */
  rows: CoachCodeRow[];
  types: CoachType[];
};

export const DEFAULT_COACH_CODE_PREFIX = "PEAGC";
export const COACH_CODE_NO_MAX = 999;

export function coachCode(prefix: string, typeCode: string, no: number) {
  return `${prefix}-${typeCode}${String(no).padStart(2, "0")}`;
}

/** "tp" -> "TP"; null when the letters or prefix would be refused by the database. */
export function parseTypeLetters(value: string) {
  const letters = value.trim().toUpperCase();
  return /^[A-Z]{1,5}$/.test(letters) ? letters : null;
}

export function parseCodePrefix(value: string) {
  const prefix = value.trim().toUpperCase();
  return /^[A-Z0-9]{2,10}$/.test(prefix) ? prefix : null;
}

export function parseTypeName(value: string) {
  const name = value.trim();
  const length = [...name].length;
  return length >= 1 && length <= 80 ? name : null;
}

/** The number box: empty = the system gives one. */
export function parseCodeNo(value: string): number | "invalid" | null {
  const text = value.trim();
  if (!text) return null;
  const no = /^\d{1,6}$/.test(text) ? Number(text) : 0;
  return no >= 1 && no <= COACH_CODE_NO_MAX ? no : "invalid";
}

/** The number the system would give next; null when the type has reached 999. */
export function nextCodeNo(rows: Pick<CoachCodeRow, "code_no" | "type_id">[], typeId: string) {
  const next = rows.reduce((max, row) => (row.type_id === typeId ? Math.max(max, row.code_no) : max), 0) + 1;
  return next <= COACH_CODE_NO_MAX ? next : null;
}

export type SavedCode = { no: number | null; typeId: string | null };

/** False when the form asks for what the instructor already has: nothing to send then. */
export function coachCodeChanges(saved: SavedCode, typeId: string | null, no: number | null) {
  if (!typeId) return Boolean(saved.typeId);
  return typeId !== saved.typeId || (no !== null && no !== saved.no);
}

/** One line under the number box: the code this form will give. */
export function coachCodeHint({ book, coachId, no, saved, typeId }: {
  book: CoachCodeBook;
  coachId?: string;
  /** as typed */
  no: string;
  saved: SavedCode;
  typeId: string;
}): { problem: boolean; text: string } {
  const type = book.types.find((item) => item.id === typeId);
  if (!type) return { problem: false, text: saved.typeId ? "บันทึกแล้วผู้สอนคนนี้จะไม่มีรหัส" : "เลือกประเภทแล้วระบบจะออกเลขให้" };
  const typed = parseCodeNo(no);
  if (typed === "invalid") return { problem: true, text: `ใส่เลข 1–${COACH_CODE_NO_MAX}` };
  if (typed === null) {
    if (type.id === saved.typeId && saved.no !== null) return { problem: false, text: `เว้นว่าง = ใช้รหัสเดิม ${coachCode(book.prefix, type.code, saved.no)}` };
    const next = nextCodeNo(book.rows, type.id);
    if (next === null) return { problem: true, text: `เลขของประเภทนี้ถึง ${COACH_CODE_NO_MAX} แล้ว พิมพ์เลขที่ยังว่างเอง` };
    return { problem: false, text: `เว้นว่าง = เลขถัดไป จะได้รหัส ${coachCode(book.prefix, type.code, next)}` };
  }
  const code = coachCode(book.prefix, type.code, typed);
  if (book.rows.some((row) => row.type_id === type.id && row.code_no === typed && row.coach_id !== coachId)) {
    return { problem: true, text: `รหัส ${code} มีผู้สอนคนอื่นใช้แล้ว` };
  }
  return { problem: false, text: type.id === saved.typeId && typed === saved.no ? `รหัสตอนนี้ ${code}` : `จะได้รหัส ${code}` };
}

/** Why the code was not given, after "บันทึกผู้สอนแล้ว แต่…". Keys: answers of set_lesson_coach_code, plus our own. */
const codeProblems: Record<string, string> = {
  "code-taken": "เลขนี้มีผู้สอนคนอื่นใช้แล้ว (นับผู้สอนที่เก็บถาวรด้วย) ใช้เลขอื่นหรือเว้นว่างให้ระบบออกเลข",
  forbidden: "บัญชีนี้ไม่มีสิทธิ์ให้รหัสผู้สอน",
  invalid: `เลขต้องเป็น 1–${COACH_CODE_NO_MAX}`,
  "not-found": "ไม่พบผู้สอนคนนี้",
  outdated: "ฐานข้อมูลยังไม่ได้อัปเดต แจ้งผู้ดูแลระบบ",
  "type-not-found": "ไม่พบประเภทผู้สอนที่เลือก อาจถูกลบไปแล้ว",
};

export function coachCodeProblem(reason: string) {
  return codeProblems[reason] ?? "ระบบขัดข้อง ลองให้รหัสอีกครั้ง";
}

/** null = the code is as asked; otherwise a reason for coachCodeProblem. */
export function coachCodeFailure(answer: unknown, errorKind: DbErrorKind | null): string | null {
  if (errorKind) return errorKind === "schema-outdated" ? "outdated" : errorKind === "permission" ? "forbidden" : "failed";
  if (answer === "code-set" || answer === "code-cleared") return null;
  return typeof answer === "string" && answer in codeProblems ? answer : "failed";
}

/** Codes for the preview (?bypass=admin). */
export function sampleCoachCodeBook(coachIds: string[]): CoachCodeBook {
  const types = [
    { code: "GI", id: "00000000-0000-4000-8000-0000000c0de2", name: "Golf Instructor" },
    { code: "TP", id: "00000000-0000-4000-8000-0000000c0de1", name: "Teaching Pro" },
  ];
  const pro = types[1];
  return {
    prefix: DEFAULT_COACH_CODE_PREFIX,
    rows: coachIds.slice(0, 1).map((coach_id) => ({ code: coachCode(DEFAULT_COACH_CODE_PREFIX, pro.code, 1), code_no: 1, coach_id, type_id: pro.id })),
    types,
  };
}
