/**
 * Learners looking after their own project classes (migration 20261222090000): the shapes the
 * database answers with, and what each answer means in Thai. Shared by the member's page, the
 * project's settings and the staff queue. The rules themselves live in the database functions.
 */

export type MoveScope = "chosen" | "project" | "same_period";

/** The rules of one project as the member's board receives them. */
export type SelfServiceRules = {
  cancel_cutoff_hours: number;
  /** make-up classes of the whole project, with the credit left (missing on an older database) */
  makeup_self_book?: boolean;
  max_waits: number;
  move_cutoff_hours: number;
  move_scope: MoveScope;
  self_cancel: boolean;
  self_move: boolean;
  waitlist: boolean;
  waitlist_auto_hours: number;
};

export type MyWait = { id: string; position: number };

export type BoardGroupRow = {
  capacity: number;
  coach: string | null;
  ends_at: string;
  /** coming classes of the group with no place left for them after a move */
  full_classes: number;
  id: string;
  location: string | null;
  my_wait: MyWait | null;
  next_at: string | null;
  own: boolean;
  /** null: they may move there now, if it has a place */
  problem: SelfServiceAnswer | null;
  starts_at: string;
  taken: number;
  waiting: number;
  /** 0 = Sunday, Bangkok */
  weekdays: number[];
};

export type BoardClassRow = {
  capacity: number;
  coach: string | null;
  ends_at: string;
  /** until when cancelling or moving out gives the class back; null when it is not theirs */
  free_until: string | null;
  id: string;
  is_extra: boolean;
  kind: "makeup" | "regular";
  location: string | null;
  my_seat: string | null;
  my_wait: (MyWait & { give_up_seat: string | null }) | null;
  /** until when the system itself hands out places in it */
  open_until: string;
  round_id: string | null;
  session_index: number | null;
  starts_at: string;
  taken: number;
  waiting: number;
};

/** Notices about free places (migration 20261229100000): what the project sends, and whether this learner turned them off. */
export type PlaceAlerts = { free: boolean; new: boolean; off: boolean };

/** One element of public.my_class_boards(). Other learners appear only as counts. */
export type ClassBoard = {
  /** missing on an older database */
  alerts?: PlaceAlerts;
  booking_id: string;
  classes: BoardClassRow[];
  /** classes left to place (not booked, not used) */
  credit: number;
  groups: BoardGroupRow[];
  project: string;
  round_id: string;
  rules: SelfServiceRules;
  session_count: number;
  waits: number;
};

export type SelfServiceAnswer =
  | "already-in" | "already-in-group" | "already-waiting" | "booked" | "cancel-now-late" | "cancelled" | "cancelled-late" | "class-cancelled" | "credit-returned" | "disabled" | "dropped"
  | "forbidden" | "full" | "give-up-late" | "group-closed" | "group-full" | "group-over" | "left" | "max-waits" | "moved" | "no-credit" | "no-late-credit" | "not-active"
  | "not-booked" | "not-found" | "not-linked" | "not-waiting" | "other-run" | "overlap" | "same-group" | "started" | "too-late" | "waiting";

const DONE = new Set<string>(["booked", "cancelled", "cancelled-late", "credit-returned", "dropped", "left", "moved", "waiting"]);
export const selfServiceDone = (answer: string) => DONE.has(answer);

/** What went wrong, for the learner (`staff` = the same for someone looking at the queue). */
const PROBLEMS: Record<string, { learner: string; staff: string }> = {
  "already-in": { learner: "คุณอยู่ในคาบนี้แล้ว", staff: "อยู่ในคาบนี้แล้ว" },
  "already-in-group": { learner: "คุณมีที่ในกลุ่มนี้แล้ว", staff: "มีที่ในกลุ่มนี้แล้ว" },
  "already-waiting": { learner: "คุณรอคิวนี้อยู่แล้ว", staff: "รอคิวนี้อยู่แล้ว" },
  "class-cancelled": { learner: "คาบนี้ถูกยกเลิก", staff: "คาบถูกยกเลิก" },
  disabled: { learner: "โครงการนี้ยังไม่เปิดให้ทำเอง ติดต่อเจ้าหน้าที่ชมรม", staff: "ยังไม่เปิดให้ผู้เรียนทำเองในหน้าตั้งค่าโครงการ" },
  forbidden: { learner: "ทำรายการนี้ไม่ได้ ติดต่อเจ้าหน้าที่ชมรม", staff: "ไม่มีสิทธิ์ทำรายการนี้" },
  full: { learner: "คาบนี้เต็มแล้ว", staff: "คาบเต็ม" },
  "give-up-late": { learner: "คาบเดิมใกล้ถึงเวลาเรียนแล้ว ย้ายออกไม่ได้", staff: "คาบเดิมที่จะคืนใกล้เวลาเรียนเกินไป" },
  "group-closed": { learner: "กลุ่มนี้ปิดรับ", staff: "กลุ่มปิดรับ" },
  "group-full": { learner: "กลุ่มนี้เต็มแล้ว", staff: "กลุ่มเต็ม" },
  "group-over": { learner: "กลุ่มนี้เรียนครบแล้ว", staff: "กลุ่มไม่มีคาบที่เหลือ" },
  "max-waits": { learner: "คุณรอคิวครบจำนวนที่กำหนดแล้ว ออกจากคิวเดิมก่อน", staff: "รอคิวครบจำนวนแล้ว" },
  "no-credit": { learner: "ไม่มีสิทธิ์เรียนเหลือ เลือกคาบเดิมที่จะย้ายออกก่อน", staff: "ไม่มีสิทธิ์เรียนเหลือ" },
  "no-late-credit": { learner: "คาบนี้ไม่มีสิทธิ์ค้างให้คืน", staff: "คาบนี้คืนสิทธิ์ไปแล้ว หรือผู้เรียนกลับมาเรียนแล้ว" },
  "not-active": { learner: "คาบหรือการสมัครนี้ถูกยกเลิกแล้ว", staff: "คาบหรือการสมัครถูกยกเลิกแล้ว" },
  "not-booked": { learner: "คาบนี้ยกเลิกไปแล้วหรือเช็กชื่อแล้ว", staff: "คาบนี้ยกเลิกไปแล้วหรือเช็กชื่อแล้ว" },
  "not-found": { learner: "ไม่พบรายการนี้ ลองโหลดหน้าใหม่", staff: "ไม่พบรายการนี้" },
  "not-linked": { learner: "ใบสมัครยังไม่ผูกกับสมาชิก ติดต่อเจ้าหน้าที่ชมรม", staff: "ใบสมัครยังไม่ผูกกับสมาชิก" },
  "not-waiting": { learner: "คิวนี้ปิดไปแล้ว", staff: "คิวนี้ปิดไปแล้ว" },
  "other-run": { learner: "ย้ายได้เฉพาะในช่วงเวลาของกลุ่มตัวเอง", staff: "อยู่คนละช่วงเวลากับกลุ่มของผู้เรียน" },
  overlap: { learner: "ตรงกับคาบเรียนอื่นของคุณ", staff: "เวลาชนกับคาบอื่นของผู้เรียน" },
  "same-group": { learner: "คุณอยู่กลุ่มนี้แล้ว", staff: "อยู่กลุ่มนี้แล้ว" },
  started: { learner: "คาบนี้เริ่มไปแล้ว", staff: "คาบเริ่มไปแล้ว" },
  "too-late": { learner: "ใกล้เวลาเรียนเกินไป ติดต่อเจ้าหน้าที่ชมรม", staff: "ใกล้เวลาเรียนเกินกำหนดในการตั้งค่า" },
};

export function selfServiceProblem(answer: string, who: "learner" | "staff" = "learner") {
  return PROBLEMS[answer]?.[who] ?? (who === "learner" ? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง" : "ทำรายการไม่สำเร็จ");
}
