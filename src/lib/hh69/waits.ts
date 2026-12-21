import { formatThaiDateShort } from "../display";
import { hh69AdminRoundLabel, hh69ApplicantName, hh69BangkokClock } from "./admin";
import { selfServiceDone, selfServiceProblem } from "./self-service";
import { hh69OffScheduleName } from "./session-plan";
import type { Hh69Booking, Hh69Round } from "./types";

/**
 * The queue for full classes and groups, and who moved where, as staff see them (hh69.waits and
 * hh69.moves, migration 20261222090000). Pure: the reads are in sessions.ts.
 */

type Group = Pick<Hh69Round, "ends_at" | "starts_at" | "weekdays">;
type Name = Pick<Hh69Booking, "first_name" | "last_name" | "nickname">;

/** A row of hh69.waits still waiting, with what it waits for. */
export type WaitRow = {
  bookings: Name & { rounds: Group | null };
  cohort_id: string;
  cohorts: { is_test: boolean; title: string; waitlist_auto_hours: number; waitlist_enabled: boolean };
  created_at: string;
  /** their own class they give up when their turn comes */
  give_up: { sessions: { starts_at: string } | null; status: string } | null;
  id: string;
  last_problem: string | null;
  round_id: string | null;
  rounds: (Group & { booked: number; capacity: number; coach: string | null }) | null;
  session_id: string | null;
  sessions: {
    capacity: number;
    coach_name: string | null;
    ends_at: string;
    is_extra: boolean;
    kind: string;
    rounds: { coach: string | null } | null;
    seats: { status: string }[];
    session_index: number | null;
    starts_at: string;
    status: string;
  } | null;
};

export type WaitPerson = {
  /** what they leave when they get the place */
  givesUp: string | null;
  id: string;
  name: string;
  since: string;
  /** why the system passed them over; null when it has nothing to give out, or the whole queue has one reason */
  why: string | null;
};

/** Everyone waiting for one class or one group, first in line first. */
export type WaitQueue = {
  coach: string | null;
  cohortId: string;
  free: number;
  isTest: boolean;
  kind: "class" | "group";
  label: string;
  /** why the system gives out no place of this class or group by itself */
  note: string | null;
  people: WaitPerson[];
  project: string;
  /** hh69.sessions or hh69.rounds id */
  targetId: string;
};

const HOUR = 3_600_000;
const CLOSED = "ปิดคิวรอไว้ในตั้งค่าโครงการ ระบบจึงไม่จัดให้เอง";

export function classTimeLabel(startsAt: string, endsAt?: string) {
  return `${formatThaiDateShort(startsAt)} ${hh69BangkokClock(startsAt)}${endsAt ? `–${hh69BangkokClock(endsAt)}` : ""} น.`;
}

function givesUp(row: WaitRow) {
  if (row.round_id) return row.bookings.rounds ? `กลุ่ม${hh69AdminRoundLabel(row.bookings.rounds)}` : null;
  if (!row.give_up?.sessions) return null;
  return `คาบ ${classTimeLabel(row.give_up.sessions.starts_at)}${row.give_up.status === "booked" ? "" : " (ยกเลิกหรือเช็กชื่อไปแล้ว)"}`;
}

/** The queues that can still move, classes by time and then groups. Rows come first in line first (hh69LoadWaits). */
export function waitQueues(rows: readonly WaitRow[], nowMs: number): WaitQueue[] {
  const queues = new Map<string, WaitQueue>();
  const order = new Map<string, string>();
  for (const row of rows) {
    const { rounds: group, sessions: session } = row;
    const key = row.session_id ?? row.round_id ?? "";
    let queue = queues.get(key);
    if (!queue) {
      const rules = row.cohorts;
      const base = { cohortId: row.cohort_id, isTest: rules.is_test, people: [], project: rules.title, targetId: key };
      if (session) {
        const startsAt = Date.parse(session.starts_at);
        // A class that is over keeps its last waits as they were: nothing to do about them.
        if (session.status !== "scheduled" || startsAt <= nowMs) continue;
        order.set(key, `1 ${new Date(startsAt).toISOString()}`);
        const free = Math.max(0, session.capacity - session.seats.filter((seat) => seat.status !== "cancelled").length);
        queue = {
          ...base,
          coach: session.coach_name ?? session.rounds?.coach ?? null,
          free,
          kind: "class",
          label: `${classTimeLabel(session.starts_at, session.ends_at)} · ${session.kind === "makeup" ? hh69OffScheduleName(session) : `ครั้งที่ ${session.session_index}`}`,
          note: !free
            ? null
            : !rules.waitlist_enabled
              ? CLOSED
              : startsAt - rules.waitlist_auto_hours * HOUR < nowMs
                ? `เหลือไม่ถึง ${rules.waitlist_auto_hours} ชม. ก่อนเรียน ระบบจึงไม่จัดให้เอง`
                : null,
        };
      } else if (group) {
        const free = Math.max(0, group.capacity - group.booked);
        order.set(key, `2 ${group.starts_at}`);
        queue = { ...base, coach: group.coach, free, kind: "group", label: `กลุ่ม${hh69AdminRoundLabel(group)}`, note: free && !rules.waitlist_enabled ? CLOSED : null };
      } else continue;
      queues.set(key, queue);
    }
    queue.people.push({
      givesUp: givesUp(row),
      id: row.id,
      name: hh69ApplicantName(row.bookings),
      since: row.created_at,
      why: !queue.free || queue.note ? null : row.last_problem ? selfServiceProblem(row.last_problem, "staff") : "มีที่ว่างแล้ว แต่ระบบยังไม่ได้จัดให้",
    });
  }
  const place = (queue: WaitQueue) => `${order.get(queue.targetId)} ${queue.targetId}`;
  return [...queues.values()].sort((a, b) => (place(a) < place(b) ? -1 : 1));
}

/** Free places staff must hand out themselves: people wait and the system will not. */
export const needsStaff = (queue: WaitQueue) => queue.free > 0;

export type WaitNotice = { classes: number; cohortId: string; groups: number; title: string };

/** Per project, for the lesson pages. Test projects trouble nobody. */
export function waitNotices(queues: readonly WaitQueue[]): WaitNotice[] {
  const notices = new Map<string, WaitNotice>();
  for (const queue of queues) {
    if (!needsStaff(queue) || queue.isTest) continue;
    const notice = notices.get(queue.cohortId) ?? { classes: 0, cohortId: queue.cohortId, groups: 0, title: queue.project };
    notice[queue.kind === "class" ? "classes" : "groups"] += 1;
    notices.set(queue.cohortId, notice);
  }
  return [...notices.values()];
}

// ---------- the buttons ----------

const RESULTS: Record<string, string> = {
  booked: "จัดให้เรียนแล้ว ใช้สิทธิ์ 1 ครั้ง ผู้ที่ผูกกับสมาชิกแล้วได้รับแจ้งเตือนในแอป",
  "credit-returned": "คืนสิทธิ์ 1 ครั้งให้แล้ว ผู้ที่ผูกกับสมาชิกแล้วได้รับแจ้งเตือนในแอป",
  dropped: "นำออกจากคิวแล้ว",
  failed: "ทำรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  moved: "ย้ายให้แล้ว ที่เดิมว่างให้คนอื่น ผู้ที่ผูกกับสมาชิกแล้วได้รับแจ้งเตือนในแอป",
};

/** The answer of hh69.seat_wait / hh69.drop_wait / hh69.return_late_credit ("failed" when it did not answer). */
export function waitResult(answer: string): { done: boolean; text: string } {
  return { done: selfServiceDone(answer), text: RESULTS[answer] ?? `ทำรายการไม่ได้: ${selfServiceProblem(answer, "staff")}` };
}

// ---------- ประวัติย้าย ----------

export type MoveRow = {
  bookings: Name & { anonymized_at: string | null };
  created_at: string;
  from_group: Group | null;
  from_class: { starts_at: string } | null;
  id: number;
  kind: "cancel" | "class" | "group";
  /** the class cancelled (kind "cancel"); credit_kept: too late, so it stays used */
  seats: { credit_kept: boolean; id: string } | null;
  to_class: { starts_at: string } | null;
  to_group: Group | null;
  via: "self" | "staff" | "waitlist";
};

export type MoveEntry = { action: string; at: string; by: string; from: string | null; id: number; /** cancelled too late: staff may give this class back */ lateSeat: string | null; name: string; to: string | null };

const BY = { self: "ผู้เรียนเอง", staff: "เจ้าหน้าที่", waitlist: "คิวรอ" };

export function moveEntry(row: MoveRow): MoveEntry {
  const base = { at: row.created_at, by: BY[row.via], id: row.id, lateSeat: row.kind === "cancel" && row.seats?.credit_kept ? row.seats.id : null, name: row.bookings.anonymized_at ? "ลบข้อมูลส่วนบุคคลแล้ว" : hh69ApplicantName(row.bookings) };
  if (row.kind === "group") {
    const label = (group: Group | null) => (group ? hh69AdminRoundLabel(group) : "กลุ่มที่ลบไปแล้ว");
    return { ...base, action: "ย้ายกลุ่ม", from: label(row.from_group), to: label(row.to_group) };
  }
  const label = (session: { starts_at: string } | null) => (session ? classTimeLabel(session.starts_at) : "คาบที่ลบไปแล้ว");
  if (row.kind === "cancel") return { ...base, action: "ยกเลิกคาบ", from: label(row.from_class), to: null };
  return row.from_class ? { ...base, action: "ย้ายคาบ", from: label(row.from_class), to: label(row.to_class) } : { ...base, action: "ลงคาบ", from: null, to: label(row.to_class) };
}
