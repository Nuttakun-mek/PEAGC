import { formatThaiDateShort, formatThaiDateTime } from "@/lib/display";

import { hh69BangkokClock } from "./admin";
import type { MyProject } from "./project-flow";
import { type BoardClassRow, type BoardGroupRow, type ClassBoard, type SelfServiceRules, selfServiceDone, selfServiceProblem } from "./self-service";
import { hh69BangkokDate, hh69BangkokWeekday, hh69RoundEvery } from "./series";

/**
 * What the learner's own board (/member/classes/move) says and offers. The database decides again
 * on every action; this only keeps the page from offering what it would refuse.
 */

export const MOVE_PATH = "/member/classes/move";
/** `from` in the URL when a class is taken with the credit left instead of moving one. */
export const FROM_CREDIT = "credit";

export const boardOpen = (rules: SelfServiceRules) => rules.self_cancel || rules.self_move || rules.waitlist || Boolean(rules.makeup_self_book);
/** The database lets a learner take a class of their group when either is on. */
export const canTakeGroupClasses = (rules: SelfServiceRules) => rules.self_move || rules.waitlist;
/** A make-up class open to the whole project (no group, not an extra class). */
export const isOpenMakeup = (row: Pick<BoardClassRow, "is_extra" | "kind" | "round_id">) => row.kind === "makeup" && !row.is_extra && row.round_id === null;
/** Some class can be taken by the learner themselves. */
export const canTakeClasses = (rules: SelfServiceRules) => canTakeGroupClasses(rules) || Boolean(rules.makeup_self_book);

export const boardAnchor = (bookingId: string) => `project-${bookingId}`;
/** The list of free places on the board: where a notice about one opens (hh69.announce_place). */
export const openPlacesAnchor = (bookingId: string) => `open-${bookingId}`;

export function moveHref({ booking, bypass, from, status }: { booking?: string; bypass?: boolean; from?: string; status?: string } = {}) {
  const query = new URLSearchParams();
  if (bypass) query.set("bypass", "member");
  if (booking && from) {
    query.set("booking", booking);
    query.set("from", from);
  }
  if (status) query.set("status", status);
  const hash = booking ? `#${from ? "pick" : boardAnchor(booking)}` : "";
  return `${MOVE_PATH}${query.size ? `?${query}` : ""}${hash}`;
}

// ---------- names ----------

export function classTitle(row: Pick<BoardClassRow, "is_extra" | "kind" | "session_index">) {
  if (row.is_extra) return "คาบพิเศษ";
  if (row.kind === "makeup") return "คาบสำรอง";
  return row.session_index ? `ครั้งที่ ${row.session_index}` : "คาบเรียน";
}

export const classTime = (row: Pick<BoardClassRow, "ends_at" | "starts_at">) => `${hh69BangkokClock(row.starts_at)}–${hh69BangkokClock(row.ends_at)} น.`;
export const classWhen = (row: Pick<BoardClassRow, "ends_at" | "starts_at">) => `${formatThaiDateShort(row.starts_at)} · ${classTime(row)}`;
export const groupName = (group: Pick<BoardGroupRow, "ends_at" | "starts_at" | "weekdays">) => `${hh69RoundEvery(group)} ${classTime(group)}`;

export const freePlaces = (row: { capacity: number; taken: number }) => Math.max(0, row.capacity - row.taken);

// ---------- the learner's own classes ----------

export const ownClasses = (board: ClassBoard) => board.classes.filter((row) => row.my_seat);

const passed = (at: string | null, nowMs: number) => at !== null && Date.parse(at) < nowMs;

/** Cancelling now gives the class back (an extra class never used one). */
export const cancelGivesBack = (row: BoardClassRow, nowMs: number) => row.is_extra || !passed(row.free_until, nowMs);

/** Why this class cannot be moved to another one, or null. */
export function moveOutProblem(row: BoardClassRow, nowMs: number): string | null {
  if (row.is_extra) return "คาบพิเศษย้ายไม่ได้";
  if (passed(row.free_until, nowMs)) return `ย้ายได้ถึง ${formatThaiDateTime(row.free_until)} เลยกำหนดแล้ว`;
  return null;
}

/** The class waited for in exchange for this one, if any. */
export const waitedInstead = (board: ClassBoard, seat: string | null) =>
  seat ? (board.classes.find((row) => row.my_wait?.give_up_seat === seat) ?? null) : null;

// ---------- choosing another class ----------

/** What the URL says is being moved. `row` = null: the credit left is used. */
export type MoveSource = { row: BoardClassRow | null };

export function moveSource(board: ClassBoard, from: string | undefined, nowMs: number): MoveSource | null {
  if (!from || !canTakeClasses(board.rules)) return null;
  if (from === FROM_CREDIT) return board.credit > 0 ? { row: null } : null;
  const row = ownClasses(board).find((item) => item.my_seat === from);
  return row && !moveOutProblem(row, nowMs) ? { row } : null;
}

/** What a tap does: take the place, join the queue at `position`, or nothing and why. */
export type Tap = { kind: "no"; reason: string } | { kind: "queue"; position: number } | { kind: "take" };

const no = (reason: string): Tap => ({ kind: "no", reason });

const placeInLine = (position: number) => `คุณรออยู่ คิวที่ ${position}`;

/** Same questions in the same order as public.my_take_class. */
export function classTap(board: ClassBoard, source: MoveSource, row: BoardClassRow, nowMs: number): Tap {
  const giveUp = source.row;
  if (row.my_seat) return no(row.my_seat === giveUp?.my_seat ? "คาบที่กำลังย้าย" : "คาบของคุณ");
  const makeup = isOpenMakeup(row);
  if (makeup ? !board.rules.makeup_self_book : !canTakeGroupClasses(board.rules)) return no(selfServiceProblem("disabled"));
  if (Date.parse(row.starts_at) <= nowMs) return no(selfServiceProblem("started"));
  if (!row.is_extra && board.credit + (giveUp ? 1 : 0) <= 0) return no(selfServiceProblem("no-credit"));
  const clash = ownClasses(board).some((own) => own !== giveUp && Date.parse(own.starts_at) < Date.parse(row.ends_at) && Date.parse(row.starts_at) < Date.parse(own.ends_at));
  if (clash) return no(selfServiceProblem("overlap"));
  if (passed(row.open_until, nowMs)) return no(selfServiceProblem("too-late"));
  if (freePlaces(row)) return { kind: "take" };
  // Make-up classes have no queue.
  return makeup ? no(selfServiceProblem("full")) : queueTap(board, row, "full");
}

/** Same as public.my_move_group. */
export function groupTap(board: ClassBoard, group: BoardGroupRow): Tap {
  if (group.own) return no("กลุ่มของคุณ");
  const free = freePlaces(group);
  // Too close to a class to move now, but not to wait for a group that is full anyway.
  if (group.problem && !(group.problem === "too-late" && !free && board.rules.waitlist)) return no(selfServiceProblem(group.problem));
  if (free) return { kind: "take" };
  return queueTap(board, group, "group-full");
}

function queueTap(board: ClassBoard, row: Pick<BoardClassRow | BoardGroupRow, "my_wait" | "waiting">, full: string): Tap {
  if (!board.rules.waitlist) return no(selfServiceProblem(full));
  if (row.my_wait) return no(placeInLine(row.my_wait.position));
  if (board.waits >= board.rules.max_waits) return no(selfServiceProblem("max-waits"));
  return { kind: "queue", position: row.waiting + 1 };
}

export type BoardDay = { choices: number; date: string; free: number; items: { row: BoardClassRow; tap: Tap }[]; label: string };

/** The classes of the learner's run, by Bangkok day. */
export function boardDays(board: ClassBoard, source: MoveSource, nowMs: number): BoardDay[] {
  const days = new Map<string, BoardDay>();
  const rows = [...board.classes].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || (a.coach ?? "").localeCompare(b.coach ?? "", "th"));
  for (const row of rows) {
    const date = hh69BangkokDate(row.starts_at);
    let day = days.get(date);
    if (!day) {
      day = { choices: 0, date, free: 0, items: [], label: formatThaiDateShort(date) };
      days.set(date, day);
    }
    const tap = classTap(board, source, row, nowMs);
    day.items.push({ row, tap });
    if (tap.kind !== "no") day.choices += 1;
    if (tap.kind === "take") day.free += 1;
  }
  return [...days.values()];
}

/**
 * Places the learner could take right now, soonest first: free, not theirs, no clash, still open to
 * them. With no credit left they are the places a class of theirs could move to (credit is then
 * not asked here; the move itself checks the class given up).
 */
export function openPlaces(board: ClassBoard, nowMs: number): BoardClassRow[] {
  const asIfCredit = board.credit > 0 ? board : { ...board, credit: 1 };
  return board.classes
    .filter((row) => !row.my_seat && !row.is_extra && freePlaces(row) > 0 && classTap(asIfCredit, { row: null }, row, nowMs).kind === "take")
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id));
}

/** Whether the project sends notices about free places at all. */
export const placeAlertsSent = (board: ClassBoard) => Boolean(board.alerts && (board.alerts.free || board.alerts.new));

/** The learner's own setting, in words. */
export function placeAlertLines(board: ClassBoard): string[] {
  const alerts = board.alerts;
  if (!alerts || !placeAlertsSent(board)) return [];
  const what = [alerts.free ? "มีที่ว่างจากการยกเลิก" : null, alerts.new ? "ผู้สอนเปิดคาบสำรองใหม่" : null].filter(Boolean).join(" และ");
  return alerts.off
    ? [`ปิดการแจ้งเตือนไว้ เมื่อ${what} คุณจะไม่ได้รับแจ้ง ดูที่ว่างได้ในหน้านี้`]
    : [`เมื่อ${what} และคุณลงได้ ระบบแจ้งในหน้าสมาชิกและบนมือถือที่เปิดรับแจ้งเตือนไว้ ใครลงก่อนได้ก่อน`];
}

/** What joining the queue of a class means, for the confirm window. */
export function classQueueLines(rules: SelfServiceRules, source: MoveSource, row: BoardClassRow): string[] {
  const { row: old } = source;
  const lines = [`เมื่อมีที่ว่าง ระบบจัดให้คนแรกในคิวเองทันที จนถึง ${formatThaiDateTime(row.open_until)} (${beforeClass(rules.waitlist_auto_hours)})`];
  if (!old) return [...lines, row.is_extra ? "คาบพิเศษ ไม่ใช้สิทธิ์เรียน" : "ใช้สิทธิ์ 1 ครั้งเมื่อได้ที่"];
  lines.push(`คาบเดิม ${classWhen(old)} ยังเป็นของคุณจนกว่าจะได้ที่ใหม่`);
  if (old.free_until && Date.parse(old.free_until) < Date.parse(row.open_until)) {
    lines.push(`คาบเดิมย้ายออกได้ถึง ${formatThaiDateTime(old.free_until)} หลังจากนั้นคิวนี้จะไม่ได้ที่`);
  }
  return lines;
}

// ---------- the queues they are in ----------

export type WaitRow = { id: string; note: string; position: number; stuck: boolean; title: string };

/** Every queue of the learner; `stuck` = as things stand it cannot give them the place. */
export function waitRows(board: ClassBoard, nowMs: number): WaitRow[] {
  const closed = board.rules.waitlist ? null : "โครงการปิดคิวรอแล้ว ติดต่อเจ้าหน้าที่ชมรม";
  const groups = board.groups.flatMap((group): WaitRow[] =>
    group.my_wait
      ? [{ id: group.my_wait.id, note: closed ?? "เมื่อถึงคิว ระบบย้ายคาบที่เหลือทั้งหมดไปกลุ่มนี้", position: group.my_wait.position, stuck: closed !== null, title: `ทั้งกลุ่ม ${groupName(group)}` }]
      : [],
  );
  const classes = board.classes.flatMap((row): WaitRow[] => {
    if (!row.my_wait) return [];
    const problem = closed ?? classWaitProblem(board, row, row.my_wait.give_up_seat, nowMs);
    const old = ownClasses(board).find((own) => own.my_seat === row.my_wait?.give_up_seat);
    const note = problem ?? (old ? `แทนคาบเดิม ${classWhen(old)}` : row.is_extra ? "คาบพิเศษ ไม่ใช้สิทธิ์เรียน" : "ใช้สิทธิ์ 1 ครั้งเมื่อได้ที่");
    return [{ id: row.my_wait.id, note, position: row.my_wait.position, stuck: problem !== null, title: classWhen(row) }];
  });
  return [...groups, ...classes];
}

function classWaitProblem(board: ClassBoard, row: BoardClassRow, giveUp: string | null, nowMs: number): string | null {
  if (passed(row.open_until, nowMs)) return "ใกล้เวลาเรียนแล้ว ระบบไม่จัดให้เอง เจ้าหน้าที่เป็นผู้จัด";
  const old = giveUp ? ownClasses(board).find((own) => own.my_seat === giveUp) : undefined;
  // The class to give up went another way: its credit, if any, is among those left.
  if (!old) return row.is_extra || board.credit > 0 ? null : "ไม่มีสิทธิ์เรียนเหลือ คิวนี้จะยังไม่ได้ที่";
  return moveOutProblem(old, nowMs) ? "คาบเดิมใกล้เวลาเรียนแล้ว ย้ายออกไม่ได้ คิวนี้จะไม่ได้ที่" : null;
}

// ---------- the project's rules ----------

const beforeClass = (hours: number) => (hours ? `${hours} ชม. ก่อนเรียน` : "เวลาเริ่มเรียน");

const SCOPE = {
  chosen: "ย้ายได้ระหว่างกลุ่มที่เจ้าหน้าที่กำหนดไว้ด้วยกัน",
  project: "ย้ายได้ทุกกลุ่มในโครงการ",
  same_period: "ย้ายได้ระหว่างกลุ่มที่เริ่มวันเดียวกันและเรียนวันเดียวกัน",
} as const;

/** A group move gives the next class back too, so it is never later than cancelling with the credit returned. */
export const groupCutoffHours = (rules: Pick<SelfServiceRules, "cancel_cutoff_hours" | "move_cutoff_hours">) => Math.max(rules.move_cutoff_hours, rules.cancel_cutoff_hours);

export function ruleLines(rules: SelfServiceRules): string[] {
  const lines: string[] = [];
  if (rules.self_cancel) lines.push(`ยกเลิกคาบได้ถึง${beforeRule(rules.cancel_cutoff_hours)} โดยได้สิทธิ์คืน${rules.cancel_cutoff_hours ? " ช้ากว่านั้นยกเลิกได้ แต่เสียสิทธิ์ 1 ครั้ง" : ""}`);
  if (canTakeClasses(rules)) {
    lines.push(SCOPE[rules.move_scope]);
    lines.push(`ย้ายออกจากคาบเดิมได้ถึง${beforeRule(rules.cancel_cutoff_hours)} และเลือกคาบใหม่ได้ถึง${beforeRule(rules.waitlist_auto_hours)}`);
  }
  if (rules.self_move) lines.push(`ย้ายทั้งกลุ่มได้ถึง${beforeRule(groupCutoffHours(rules))} นับจากคาบถัดไปของกลุ่มเดิมหรือกลุ่มใหม่ คาบไหนถึงก่อนใช้คาบนั้น`);
  if (rules.waitlist) lines.push(`คาบที่ไม่ว่างเข้าคิวรอได้ ใครมาก่อนได้ก่อน รอพร้อมกันได้ไม่เกิน ${rules.max_waits} คิว`);
  if (rules.makeup_self_book) lines.push(`คาบสำรองที่ยังว่าง ลงเองได้ทุกกลุ่ม ใช้สิทธิ์ 1 ครั้ง เลือกได้ถึง${beforeRule(rules.waitlist_auto_hours)} ไม่มีคิวรอ`);
  return lines;
}

const beforeRule = (hours: number) => (hours ? ` ${beforeClass(hours)}` : beforeClass(0));

// ---------- the answer after an action ----------

const DONE_TEXT: Record<string, string> = {
  booked: "จองคาบเรียนแล้ว ดูได้ที่คาบของฉัน",
  cancelled: "ยกเลิกคาบแล้ว",
  "cancelled-late": "ยกเลิกคาบแล้ว เลยกำหนดคืนสิทธิ์ จึงใช้สิทธิ์ไป 1 ครั้ง",
  "group-moved": "ย้ายกลุ่มแล้ว คาบที่เหลือเปลี่ยนเป็นของกลุ่มใหม่ คาบที่เรียนไปแล้วยังอยู่ครบ",
  "alerts-off": "ปิดการแจ้งเตือนที่ว่างแล้ว",
  "alerts-on": "เปิดการแจ้งเตือนที่ว่างแล้ว",
  left: "ออกจากคิวแล้ว",
  moved: "ย้ายคาบแล้ว ดูวันและเวลาใหม่ได้ที่คาบของฉัน",
  waiting: "เข้าคิวแล้ว ได้ที่เมื่อไรจะมีแจ้งเตือนในหน้าสมาชิก",
};

/** The page was open past the moment cancelling is free: nothing was cancelled. */
export const CANCEL_NOW_LATE = "cancel-now-late";

export function boardNotice(status: string | undefined): { text: string; tone: "error" | "success" | "warning" } | null {
  if (!status) return null;
  if (status === CANCEL_NOW_LATE) return { text: "ยังไม่ได้ยกเลิก เพราะเพิ่งเลยกำหนดคืนสิทธิ์ ถ้ายังต้องการยกเลิกโดยเสียสิทธิ์ 1 ครั้ง กดยกเลิกอีกครั้ง", tone: "warning" };
  if (status === "group-moved" || status === "alerts-on" || status === "alerts-off" || (selfServiceDone(status) && DONE_TEXT[status])) return { text: DONE_TEXT[status], tone: status === "cancelled-late" ? "warning" : "success" };
  return { text: selfServiceProblem(status), tone: "error" };
}

// ---------- on the member page ----------

/** A project of the member page together with its board, when there is one. */
export type MyProjectWithBoard = MyProject & { board?: ClassBoard };

export function withBoards(projects: readonly MyProject[], boards: readonly ClassBoard[] | null | undefined): MyProjectWithBoard[] {
  return projects.map((project) => {
    const board = boards?.find((item) => item.booking_id === project.bookingId);
    // The board also counts classes cancelled too late, which are used up.
    return board ? { ...project, board, remaining: board.credit } : { ...project, board };
  });
}

/** Preview data (bypass mode): the same own classes as sampleMyProjects. */
export function sampleClassBoards(nowMs: number): ClassBoard[] {
  const hour = 3_600_000;
  const day = 24 * hour;
  const start = Math.floor(nowMs / day) * day + 10 * hour;
  const iso = (ms: number) => new Date(ms).toISOString();
  const location = "สนามไดรฟ์กอล์ฟตัวอย่าง";
  const weekdays = [1, 4].map((offset) => hh69BangkokWeekday(iso(start + offset * day))).sort();
  const groups = [
    { coach: "โปรสมชาย", id: "sample-group-1", late: 0, taken: 2 },
    { coach: "โปรสมหญิง", id: "sample-group-2", late: 1.25 * hour, taken: 1 },
    { coach: "โปรสมศักดิ์", id: "sample-group-3", late: 2.5 * hour, taken: 2 },
  ];
  return [
    {
      booking_id: "sample",
      classes: [1, 4, 8].flatMap((offset, index) =>
        groups.map((group, order): BoardClassRow => {
          const at = start + offset * day + group.late;
          const waited = order === 2 && index === 1;
          return {
            capacity: 2,
            coach: group.coach,
            ends_at: iso(at + hour),
            free_until: order === 0 ? iso(at - 24 * hour) : null,
            id: `sample-class-${order + 1}-${index + 1}`,
            is_extra: false,
            kind: "regular",
            location,
            my_seat: order === 0 ? `sample-${index + 2}` : null,
            my_wait: waited ? { give_up_seat: "sample-3", id: "sample-wait", position: 2 } : null,
            open_until: iso(at - 2 * hour),
            round_id: group.id,
            session_index: index + 3,
            starts_at: iso(at),
            taken: group.taken,
            waiting: waited ? 2 : 0,
          };
        }),
      ),
      credit: 0,
      groups: groups.map((group, order): BoardGroupRow => {
        const first = start - 3 * day + group.late;
        return {
          capacity: 2,
          coach: group.coach,
          ends_at: iso(first + hour),
          full_classes: 0,
          id: group.id,
          location,
          my_wait: null,
          next_at: iso(start + day + group.late),
          own: order === 0,
          problem: null,
          starts_at: iso(first),
          taken: group.taken,
          waiting: 0,
          weekdays,
        };
      }),
      project: "โครงการกอล์ฟตัวอย่าง",
      round_id: "sample-group-1",
      rules: { cancel_cutoff_hours: 24, max_waits: 2, move_cutoff_hours: 24, move_scope: "same_period", self_cancel: true, self_move: true, waitlist: true, waitlist_auto_hours: 2 },
      session_count: 5,
      waits: 1,
    },
  ];
}
