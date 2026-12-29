// "ขั้นตอนการจัดงาน": where one event stands, step by step, and the one thing to do next. Pure: the
// overview page reads the numbers, this turns them into words.

import { formatThaiDateShort, formatThaiDateTime } from "@/lib/display";
import { type EntryMode, type ReviewStatus, usesEntryForm } from "@/lib/entries/labels";
import { type EntryPaymentState, bangkokDate, entryOwesMoney, entryWindow } from "@/lib/entries/state";
import { holdsSeat, isPairable } from "@/lib/events/pairing";
import { needsRefund } from "@/lib/payments/refund";

export type WorkflowEvent = {
  archivedAt: string | null;
  capacity: number | null;
  competition: { status: string } | null;
  courseTeeId: string | null;
  entryCloseAt: string | null;
  entryMode: EntryMode;
  entryOpenAt: string | null;
  entrySlug: string | null;
  eventDate: string;
  eventType: string;
  id: string;
  memberPrice: number;
  pairingPublishedAt: string | null;
  requireAssociation: boolean;
  selectionEnabled: boolean;
  selectionPublishedAt: string | null;
  slipWithEntry: boolean;
  status: string;
};

/** One registration as far as the steps care. `review` and `payment` are null on one-press events. */
export type WorkflowRow = {
  checkedIn: boolean;
  grouped: boolean;
  payment: EntryPaymentState | null;
  review: ReviewStatus | null;
  status: string;
};

/** The club holds money for this person, or a slip that says so. */
export function moneySent(row: Pick<WorkflowRow, "payment" | "status">) {
  return row.payment === "review" || row.payment === "approved" || row.status === "payment_review" || row.status === "paid";
}

export type WorkflowCounts = {
  /** Confirmed score cards. */
  cards: number;
  checkedIn: number;
  /** In the field: may have a group, check in and get a score. */
  field: number;
  groups: number;
  /** Sent money that has to go back. */
  refunds: number;
  /** Sent back to the entrant to be corrected. */
  returned: number;
  seats: number;
  /** Slips somebody has to look at. */
  slips: number;
  ungrouped: number;
  /** Money (or a readable slip) still missing. */
  unpaid: number;
  waiting: number;
  waitlist: number;
};

export function workflowCounts(event: WorkflowEvent, rows: WorkflowRow[], { cards, groups }: { cards: number; groups: number }, now = new Date()): WorkflowCounts {
  const count = (test: (row: WorkflowRow) => boolean) => rows.filter(test).length;
  const unchecked = (row: WorkflowRow) => row.status === "pending_review" || row.status === "waitlist";
  const today = bangkokDate(now);
  const goesBack = (row: WorkflowRow) => needsRefund({ entryStatus: row.status, eventDate: event.eventDate, eventStatus: event.status, paymentStatus: moneySent(row) ? "review" : "none", today });
  return {
    cards,
    checkedIn: count((row) => isPairable(row.status) && row.checkedIn),
    field: count((row) => isPairable(row.status)),
    groups,
    refunds: count(goesBack),
    returned: count((row) => unchecked(row) && row.review === "returned"),
    seats: count((row) => holdsSeat(row.status)),
    slips: count((row) => !goesBack(row) && (row.status === "payment_review" || (unchecked(row) && row.payment === "review"))),
    ungrouped: count((row) => isPairable(row.status) && !row.grouped),
    unpaid: count((row) =>
      entryOwesMoney({ hasFee: event.memberPrice > 0, payment: row.payment ?? undefined, registrationStatus: row.status, slipWithEntry: event.slipWithEntry }),
    ),
    waiting: count((row) => unchecked(row) && row.review === "waiting"),
    waitlist: count((row) => row.status === "waitlist"),
  };
}

export type WorkflowStepKey = "setup" | "signup" | "review" | "pay" | "pairing" | "checkin" | "scores" | "results";

export type WorkflowStep = {
  detail: string;
  href: string;
  key: WorkflowStepKey;
  label: string;
  /** done; now = under way, nothing wrong; attention = somebody has to act; later = its turn has not come */
  state: "done" | "now" | "attention" | "later";
};

export type WorkflowNext = {
  /** A page to open, a link to copy, or a status to set with one press; null = nothing to do but wait. */
  action: { href: string; label: string } | { copy: string; label: string } | { label: string; status: "open" | "completed" } | null;
  detail: string;
  step: WorkflowStepKey | null;
  title: string;
};

export type WorkflowViewer = {
  /** May look at slips and decide about money. */
  canDecideMoney: boolean;
  /** May change the event: settings, open, close, finish. */
  canEdit: boolean;
  /** May check entries, group players and check them in. */
  canRun: boolean;
};

/** The steps this event has, in the order the work is done, and the next thing for this viewer to do. */
export function eventWorkflow(
  event: WorkflowEvent,
  counts: WorkflowCounts,
  viewer: WorkflowViewer & { /** the club has an account to send the fee to */ canTakeMoney: boolean },
  now = new Date(),
): { next: WorkflowNext; steps: WorkflowStep[] } {
  const form = usesEntryForm(event.entryMode);
  const fee = event.memberPrice > 0;
  // One-press events have no opening and closing time of their own.
  const window = entryWindow(form ? event : { ...event, entryCloseAt: null, entryOpenAt: null }, now);
  const today = bangkokDate(now);
  const before = today < event.eventDate;
  const after = today > event.eventDate;
  const draft = event.status === "draft";

  const { cards, checkedIn, field, groups, refunds, returned, seats, slips, ungrouped, unpaid, waiting } = counts;
  /** Played for a score, not a casual round or a training day. */
  const scored = Boolean(event.competition) || form || event.selectionEnabled || event.eventType === "tournament";
  const allCards = field > 0 && cards >= field;
  const resultsOut = event.competition?.status === "published";
  const selectionOut = !event.selectionEnabled || Boolean(event.selectionPublishedAt);
  const missing = form && !event.entrySlug ? "ยังไม่มีชื่อลิงก์" : form && fee && !viewer.canTakeMoney ? "ยังไม่ตั้งบัญชีรับเงิน" : null;

  const page = `/admin/events/${event.id}`;
  const settings = `/admin/events?edit=${event.id}`;
  const payments = (stage?: "awaiting_review" | "refund_due") => `/admin/payments?event=${event.id}${stage ? `&stage=${stage}` : ""}`;
  const fix = missing === "ยังไม่ตั้งบัญชีรับเงิน" ? "/admin/payments/settings" : settings;
  const unpaidList = `${page}?view=unpaid#participants`;

  const steps: WorkflowStep[] = [];
  const add = (key: WorkflowStepKey, label: string, href: string, [state, detail]: [WorkflowStep["state"], string]) => steps.push({ detail, href, key, label, state });

  add("setup", "ตั้งค่า", fix, missing ? ["attention", missing] : scored && !event.courseTeeId ? ["now", "ยังไม่เลือกสนามและที"] : ["done", "ครบแล้ว"]);

  add(
    "signup",
    "เปิดรับสมัคร",
    "#signup",
    draft
      ? ["now", "ยังไม่เปิด"]
      : window === "not_yet"
        ? ["now", `เปิด ${formatThaiDateTime(event.entryOpenAt)}`]
        : window === "open"
          ? ["now", `รับแล้ว ${seats}${event.capacity ? `/${event.capacity}` : ""} คน`]
          : ["done", `ปิดแล้ว ${seats} คน`],
  );

  if (form && (event.requireAssociation || waiting || returned)) {
    add(
      "review",
      "ตรวจสิทธิ์",
      `${page}/entries`,
      waiting ? ["attention", `รอตรวจ ${waiting} ใบ`] : returned ? ["now", `รอผู้สมัครแก้ ${returned} ใบ`] : seats ? ["done", "ตรวจครบแล้ว"] : ["later", "ยังไม่มีใบสมัคร"],
    );
  }

  if (fee) {
    const owed = [slips && `รอตรวจสลิป ${slips}`, unpaid && `ค้างชำระ ${unpaid}`].filter(Boolean).join(" · ");
    add(
      "pay",
      "เก็บเงิน",
      viewer.canDecideMoney ? payments(slips ? "awaiting_review" : refunds && !unpaid ? "refund_due" : undefined) : unpaidList,
      owed
        ? [slips || window === "closed" ? "attention" : "now", `${owed} คน`]
        : refunds
          ? ["attention", `ต้องคืนเงิน ${refunds} คน`]
          : seats
            ? ["done", "ครบแล้ว"]
            : ["later", "ยังไม่มีผู้สมัคร"],
    );
  }

  if (scored || groups || event.eventType !== "training") {
    add(
      "pairing",
      "จัดก๊วน",
      `${page}/pairing`,
      !field
        ? ["later", "ยังไม่มีผู้เล่น"]
        : ungrouped
          ? [groups ? "attention" : window === "closed" ? "now" : "later", `ยังไม่มีก๊วน ${ungrouped} คน`]
          : event.pairingPublishedAt
            ? ["done", `ประกาศแล้ว ${groups} ก๊วน`]
            : ["now", "จัดครบ ยังไม่ประกาศ"],
    );
  }

  add(
    "checkin",
    "เช็กอิน",
    "#participants",
    before || !field ? ["later", formatThaiDateShort(event.eventDate)] : [after || checkedIn >= field ? "done" : "now", `มาแล้ว ${checkedIn}/${field} คน`],
  );

  if (scored) {
    add(
      "scores",
      "สกอร์",
      `${page}/scoring`,
      !event.competition
        ? [before ? "now" : "attention", "ยังไม่ตั้งกติกา"]
        : allCards
          ? ["done", `ยืนยันครบ ${cards} ใบ`]
          : before
            ? ["later", "ตั้งกติกาแล้ว"]
            : [after ? "attention" : "now", `ยืนยันแล้ว ${cards}/${field} ใบ`],
    );
    add(
      "results",
      "ประกาศผล",
      `${page}/results`,
      resultsOut && selectionOut
        ? ["done", "ประกาศแล้ว"]
        : resultsOut
          ? ["now", "ยังไม่ประกาศผลคัดตัว"]
          : allCards
            ? ["now", "พร้อมประกาศ"]
            : ["later", "หลังแข่งจบ"],
    );
  }

  const go = (step: WorkflowStepKey, title: string, detail: string, href: string, label: string): WorkflowNext => ({ action: { href, label }, detail, step, title });
  const wait = (title: string, detail: string, step: WorkflowStepKey | null = null): WorkflowNext => ({ action: null, detail, step, title });
  const { canDecideMoney, canEdit, canRun } = viewer;
  const day = !before && !after;
  const live = event.status === "open" || event.status === "closed";
  const closed = window === "closed";

  // The first line that applies is the one shown.
  const rules: [unknown, WorkflowNext][] = [
    [event.archivedAt, wait("เก็บถาวรแล้ว", "ซ่อนจากรายการและหน้าสมาชิก นำกลับมาได้ที่ “สถานะของกิจกรรม” ท้ายหน้านี้")],
    [event.status === "cancelled" && refunds && canDecideMoney, go("pay", `ยกเลิกแล้ว ต้องคืนเงิน ${refunds} คน`, "ดูรายชื่อและบันทึกการคืนเงินในหน้าการเงิน", payments("refund_due"), "ไปหน้าการเงิน")],
    [event.status === "cancelled", wait("กิจกรรมถูกยกเลิก", "ผู้สมัครเห็นว่ากิจกรรมนี้ยกเลิกแล้ว")],

    [draft && !canEdit, wait("ยังเป็นฉบับร่าง", "ผู้ดูแลชมรมหรือกรรมการเป็นผู้เปิดรับสมัคร", "signup")],
    [draft && after, go("setup", "วันจัดงานผ่านไปแล้ว", "แก้วันที่ก่อนเปิดรับสมัคร", settings, "แก้วันที่")],
    [draft && missing, go("setup", missing ?? "", fix === settings ? "ตั้งชื่อลิงก์ก่อน แล้วจึงเปิดรับสมัคร" : "ผู้สมัครต้องเห็นบัญชีที่จะโอน ตั้งครั้งเดียวใช้ได้ทุกกิจกรรม", fix, fix === settings ? "ตั้งชื่อลิงก์" : "ตั้งบัญชีรับเงิน")],
    [draft, {
      action: { label: "เปิดรับสมัคร", status: "open" },
      detail: !form
        ? "สมาชิกจะเห็นปุ่มสมัครในหน้ากิจกรรม"
        : event.entryOpenAt && now < new Date(event.entryOpenAt)
          ? `ฟอร์มจะเริ่มรับใบสมัคร ${formatThaiDateTime(event.entryOpenAt)}`
          : "เปิดแล้วส่งลิงก์ให้ผู้สมัครได้ทันที",
      step: "signup",
      title: "พร้อมเปิดรับสมัคร",
    }],

    [live && !after && waiting && canRun, go("review", `ตรวจใบสมัคร ${waiting} ใบ`, fee && canDecideMoney ? "เทียบกับข้อมูลสมาคม ดูยอดในสลิป แล้วอนุมัติพร้อมกัน" : "เทียบกับข้อมูลสมาคม แล้วอนุมัติ", `${page}/entries`, "ตรวจใบสมัคร")],
    [live && before && slips && canDecideMoney, go("pay", `ตรวจสลิป ${slips} คน`, "ยืนยันยอดแล้วผู้สมัครได้ที่นั่งแน่นอน", payments("awaiting_review"), "ตรวจสลิป")],

    [live && window === "not_yet", wait(`จะเปิดรับสมัคร ${formatThaiDateTime(event.entryOpenAt)}`, "ฟอร์มเปิดเองตามเวลา ส่งลิงก์ล่วงหน้าได้", "signup")],
    [live && before && window === "open", {
      action: { copy: form ? `/apply/${event.entrySlug}` : `/events/${event.id}`, label: form ? "คัดลอกลิงก์รับสมัคร" : "คัดลอกลิงก์กิจกรรม" },
      detail: form && event.entryCloseAt ? `ปิดรับเอง ${formatThaiDateTime(event.entryCloseAt)}` : "ยังไม่ได้ตั้งเวลาปิด กดปิดรับสมัครเองเมื่อครบ",
      step: "signup",
      title: seats ? "กำลังรับสมัคร ส่งลิงก์ต่อได้" : "ส่งลิงก์ให้ผู้สมัคร",
    }],

    [live && before && closed && unpaid && !groups && canRun, go("pay", `ตามค่าสมัคร ${unpaid} คน`, "โทรได้จากรายชื่อ ก่อนเริ่มจัดก๊วน", unpaidList, "ดูรายชื่อค้างชำระ")],
    [live && !after && (closed || day) && ungrouped && canRun && (scored || groups || event.eventType !== "training"), go("pairing", `จัดก๊วนให้ ${ungrouped} คน`, "ลากชื่อลงก๊วน หรือให้ระบบจัดให้ แล้วตั้งเวลาออกตัว", `${page}/pairing`, "จัดก๊วน")],
    [live && before && closed && groups && !event.pairingPublishedAt && canRun, go("pairing", "ประกาศก๊วนและเวลาออกตัว", "จัดครบทุกคนแล้ว ประกาศให้ผู้เล่นเห็นก๊วนของตัวเอง", `${page}/pairing`, "ไปประกาศก๊วน")],
    [live && day && canRun && field && checkedIn < field && !cards, go("checkin", "เช็กอินผู้เล่น", `มาแล้ว ${checkedIn}/${field} คน`, "#participants", "ค้นหาและเช็กอิน")],
    [live && (closed || day || after) && scored && field && !event.competition, go("scores", "ตั้งกติกาการแข่งขัน", "เลือกวิธีคิดคะแนนและใครเป็นคนลงสกอร์", `${page}/scoring`, "ตั้งกติกา")],
    [live && before && closed && unpaid && canRun, go("pay", `ตามค่าสมัคร ${unpaid} คน`, "โทรได้จากรายชื่อ", unpaidList, "ดูรายชื่อค้างชำระ")],
    [live && before && !field, wait("ยังไม่มีผู้เล่น", form ? "เปิดรับสมัครอีกครั้ง หรือเพิ่มผู้สมัครเองในหน้าใบสมัคร" : "เปิดรับสมัครอีกครั้งเมื่อพร้อม", "signup")],
    [live && before, wait(`พร้อมแล้ว รอวันงาน ${formatThaiDateShort(event.eventDate)}`, "ถึงวันงาน เช็กอินผู้เล่นได้จากหน้านี้", "checkin")],

    [!draft && scored && event.competition && field && !resultsOut && !allCards, go("scores", after ? `ยืนยันการ์ดที่เหลือ ${field - cards} ใบ` : "ติดตามสกอร์", after ? "คนที่ไม่ได้แข่ง ให้กด “ไม่มา” ในรายชื่อ" : `ยืนยันแล้ว ${cards}/${field} ใบ`, `${page}/scoring`, "ไปหน้าสกอร์")],
    [!draft && scored && allCards && !resultsOut, go("results", "ประกาศผลการแข่งขัน", `การ์ดยืนยันครบ ${cards} ใบแล้ว`, `${page}/results`, "ไปประกาศผล")],
    [!draft && resultsOut && !selectionOut, go("results", "ประกาศผลคัดตัว", "เลือกตัวจริงและตัวสำรอง แล้วประกาศ", `${page}/results`, "ไปหน้าคัดตัว")],
    [!draft && refunds && canDecideMoney, go("pay", `คืนเงิน ${refunds} คน`, "คนที่ยกเลิกหรือไม่ผ่านการตรวจหลังส่งสลิปแล้ว", payments("refund_due"), "ไปหน้าการเงิน")],
    [event.status === "completed", wait("เสร็จสิ้นแล้ว", "รายชื่อ สกอร์ และผลยังดูได้ที่แท็บด้านบน")],
    [after && canEdit, { action: { label: "ทำเครื่องหมายว่าเสร็จสิ้น", status: "completed" }, detail: "ปิดงานแล้วรายชื่อ สกอร์ และผลยังดูได้", step: null, title: "จบงานแล้ว" }],
    [true, wait(after ? "จบงานแล้ว" : "วันนี้วันงาน", field ? `ผู้เล่น ${field} คน เช็กอินแล้ว ${checkedIn} คน` : "ยังไม่มีผู้เล่น", "checkin")],
  ];
  return { next: rules.find(([applies]) => applies)![1], steps };
}
