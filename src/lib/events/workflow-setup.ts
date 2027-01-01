// The event form of /admin/events, read and checked in one place. The server action saves what this
// returns; the form in the browser uses the same helpers for the suggested link name and the tees.

import { type SelectionSlots, isEntryMode, usesEntryForm } from "@/lib/entries/labels";
import { isValidTime } from "@/lib/events/pairing";
import { HH69_SLUG_MAX, HH69_SLUG_MIN, hh69FromDatetimeLocal, hh69NormalizeSlug, hh69NormalizeTerms, hh69SlugProblem } from "@/lib/hh69/admin";
import { hasCorruptedText } from "@/lib/text-integrity";

/** Who may create, change, open and close an event (the write policy of the events table). */
export const eventAdminRoles = ["platform_owner", "club_admin", "committee"];

export const DEFAULT_DIVISIONS = ["ชาย", "หญิง"];
const DIVISION_MAX = 60;

/** One row of "ประเภทการแข่งขัน". `was` = the stored name ("" when new), `tee` = "" for the event's own tee. */
export type DivisionRow = { name: string; tee: string; was: string };

/** The fields that can be wrong, named like the inputs. */
export type EventField =
  | "capacity"
  | "description"
  | "divisions"
  | "entryCloseAt"
  | "entryOpenAt"
  | "entrySlug"
  | "entryTerms"
  | "eventDate"
  | "guestPrice"
  | "includes"
  | "lookupLabel"
  | "lookupUrl"
  | "memberPrice"
  | "name"
  | "teeOffTime"
  | "venue";

export type EventErrors = Partial<Record<EventField, string>>;

/** The five eligibility lists of one-press events: input name, column, and the directory column they are matched against. */
export const targetFields = [
  { column: "work_line", key: "targetWorkLines", label: "สายงาน", stored: "target_work_lines" },
  { column: "bureau", key: "targetBureaus", label: "สำนัก", stored: "target_bureaus" },
  { column: "division", key: "targetDivisions", label: "ฝ่าย", stored: "target_divisions" },
  { column: "department", key: "targetDepartments", label: "กอง", stored: "target_departments" },
  { column: "section", key: "targetSections", label: "แผนก", stored: "target_sections" },
] as const;

export const slugTakenMessage = "ชื่อลิงก์นี้ถูกใช้แล้ว ตั้งชื่ออื่น เช่น เติมวันที่หรือเลขต่อท้าย";

function readDivisions(value: string): DivisionRow[] {
  try {
    const rows: unknown = JSON.parse(value || "[]");
    if (!Array.isArray(rows)) return [];
    const text = (input: unknown) => String(input ?? "").replace(/\s+/g, " ").trim();
    return rows
      .map((row) => ({ name: text(row?.name), tee: text(row?.tee), was: text(row?.was) }))
      .filter((row) => row.name || row.was);
  } catch {
    return [];
  }
}

function divisionProblem(rows: DivisionRow[]) {
  if (rows.some((row) => !row.name)) return "ใส่ชื่อประเภทให้ครบ หรือลบช่องที่ว่าง";
  if (rows.some((row) => row.name.length > DIVISION_MAX)) return `ชื่อประเภทยาวได้ไม่เกิน ${DIVISION_MAX} ตัวอักษร`;
  const twice = rows.find((row, index) => rows.findIndex((other) => other.name === row.name) !== index);
  return twice ? `มีประเภท “${twice.name}” ซ้ำกัน` : null;
}

/**
 * The columns of `events` this form writes, and what is wrong per field. Parts the form did not show
 * (the link settings of a one-press event, the guest price of a form event) are not in `columns`, so
 * changing how people enter never clears them. `open` = the event takes entries now.
 */
export function readEventForm(formData: FormData, { canTakeMoney, open }: { canTakeMoney: boolean; open: boolean }) {
  const errors: EventErrors = {};
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  const words = (key: EventField) => {
    const value = text(key);
    if (hasCorruptedText(value)) errors[key] = "ข้อความเสียหาย (แสดงเป็น ???) พิมพ์ใหม่อีกครั้ง";
    return value || null;
  };
  const amount = (key: "guestPrice" | "memberPrice") => {
    const value = Number(text(key).replace(/,/g, "") || 0);
    if (!Number.isFinite(value) || value < 0) errors[key] = "ใส่จำนวนเงินเป็นตัวเลข หรือเว้นว่างถ้าไม่เก็บเงิน";
    return value;
  };

  const name = words("name");
  if (!name) errors.name = "ตั้งชื่อกิจกรรม";
  const eventDate = text("eventDate");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) errors.eventDate = "เลือกวันที่";
  const afterTheDay = (time: string) => !errors.eventDate && time.slice(0, 10) > eventDate;
  const teeOffTime = text("teeOffTime");
  if (teeOffTime && !isValidTime(teeOffTime)) errors.teeOffTime = "เวลาไม่ถูกต้อง ใส่แบบ 07:30";
  const capacity = Number(text("capacity") || 0);
  if (!Number.isInteger(capacity) || capacity < 0) errors.capacity = "ใส่จำนวนคนเป็นเลขจำนวนเต็ม หรือเว้นว่างถ้าไม่จำกัด";

  const rawMode = formData.get("entryMode");
  const mode = isEntryMode(rawMode) ? rawMode : "member";
  const fee = amount("memberPrice");
  if (usesEntryForm(mode) && open && fee > 0 && !canTakeMoney && !errors.memberPrice) {
    errors.memberPrice = "กำลังเปิดรับสมัครอยู่ แต่ยังไม่ได้ตั้งบัญชีรับเงิน ผู้สมัครจะโอนไม่ได้ ตั้งบัญชีก่อน หรือปิดรับสมัครก่อน";
  }

  const columns: Record<string, unknown> = {
    capacity: capacity || null,
    description: words("description"),
    entry_mode: mode,
    event_date: eventDate,
    event_type: text("eventType") || "golf_round",
    includes: words("includes"),
    member_price: fee,
    name,
    tee_off_time: teeOffTime || null,
    venue: words("venue"),
  };
  // The database fills the course from the tee.
  if (formData.has("courseTeeId")) Object.assign(columns, { course_id: null, course_tee_id: text("courseTeeId") || null });

  if (formData.has("guestPrice")) {
    columns.guest_price = amount("guestPrice");
    for (const target of targetFields) {
      columns[target.stored] = text(target.key).split(",").map((item) => item.trim()).filter(Boolean);
    }
  }

  let divisions: DivisionRow[] | null = null;
  if (formData.has("entrySlug")) {
    const slug = hh69NormalizeSlug(text("entrySlug"));
    if (hh69SlugProblem(slug)) {
      errors.entrySlug = slug
        ? `ใช้ได้เฉพาะ a–z ตัวเล็ก 0–9 และขีด (-) ยาว ${HH69_SLUG_MIN}–${HH69_SLUG_MAX} ตัว`
        : "ตั้งชื่อลิงก์ เช่น selection-jan-2027";
    }

    const openAt = hh69FromDatetimeLocal(text("entryOpenAt"));
    const closeAt = hh69FromDatetimeLocal(text("entryCloseAt"));
    if (openAt === undefined) errors.entryOpenAt = "เลือกวันและเวลาเปิดใหม่อีกครั้ง";
    else if (openAt && afterTheDay(openAt)) errors.entryOpenAt = "เวลาเปิดรับสมัครต้องไม่เกินวันจัดงาน";
    if (closeAt === undefined) errors.entryCloseAt = "เลือกวันและเวลาปิดใหม่อีกครั้ง";
    else if (closeAt && openAt && closeAt <= openAt) errors.entryCloseAt = "เวลาปิดรับสมัครต้องหลังเวลาเปิด";
    else if (closeAt && afterTheDay(closeAt)) errors.entryCloseAt = "เวลาปิดรับสมัครต้องไม่เกินวันจัดงาน";

    divisions = readDivisions(text("divisions"));
    const problem = divisionProblem(divisions) ?? (divisions.some((row) => hasCorruptedText(row.name)) ? "ชื่อประเภทเสียหาย พิมพ์ใหม่อีกครั้ง" : null);
    if (problem) errors.divisions = problem;

    const lookupUrl = text("lookupUrl");
    if (lookupUrl && (!/^https:\/\/[^\s]+\.[^\s]+$/.test(lookupUrl) || lookupUrl.length > 1000)) {
      errors.lookupUrl = "วางลิงก์ทั้งบรรทัด ขึ้นต้นด้วย https://";
    }
    const lookupLabel = words("lookupLabel");
    if (lookupLabel && lookupLabel.length > 80) errors.lookupLabel = "ข้อความบนลิงก์ยาวได้ไม่เกิน 80 ตัวอักษร";

    Object.assign(columns, {
      association_lookup_label: lookupUrl ? lookupLabel : null,
      association_lookup_url: lookupUrl || null,
      // Ids of another course are ignored by the database, so nothing else has to be checked here.
      division_tees: Object.fromEntries(divisions.filter((row) => /^[0-9a-f-]{36}$/i.test(row.tee)).map((row) => [row.name, row.tee])),
      entry_close_at: closeAt ?? null,
      entry_divisions: divisions.map((row) => row.name),
      entry_open_at: openAt ?? null,
      entry_slug: slug,
      entry_terms: hh69NormalizeTerms(words("entryTerms") ?? "") || null,
      entry_terms_scroll: formData.has("entryTermsScroll"),
      require_association: formData.has("requireAssociation"),
      require_club_member: formData.has("requireClubMember"),
      slip_with_entry: formData.has("slipWithEntry"),
    });
  }

  return { columns, divisions, errors };
}

/** Divisions that got another name: the people in them move along. */
export function renamedDivisions(rows: DivisionRow[]) {
  return rows.filter((row) => row.was && row.was !== row.name).map((row) => ({ from: row.was, to: row.name }));
}

/** The team sizes set per division follow a new name. */
export function renameSlots(slots: SelectionSlots, renamed: { from: string; to: string }[]): SelectionSlots {
  const names = new Map(renamed.map((item) => [item.from, item.to]));
  const kept = Object.entries(slots).filter(([division]) => !renamed.some((item) => item.to === division) || names.has(division));
  return Object.fromEntries(kept.map(([division, size]) => [names.get(division) ?? division, size]));
}

// ---------- suggested link name ----------

const thaiWords: [RegExp, string][] = [
  [/คัดตัว|คัดเลือก/, "selection"],
  [/แชมป์/, "championship"],
  [/ถ้วย/, "cup"],
  [/การกุศล/, "charity"],
  [/ประจำเดือน/, "monthly"],
  [/อบรม|ฝึก/, "training"],
  [/แข่ง/, "tournament"],
];
const typeWords: Record<string, string> = { charity: "charity", tournament: "tournament", training: "training" };
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "คัดตัวนักกีฬา" on 16 January 2027 → selection-jan-2027; with the day, then a number, when that is taken. */
export function suggestEntrySlug(event: { eventDate: string; eventType: string; name: string }, taken: readonly string[] = []) {
  const latin = hh69NormalizeSlug(event.name.replace(/[^A-Za-z]+/g, " "))
    .split("-")
    .filter((word) => word.length > 1 && word !== "pea" && word !== "peagc");
  const thai = thaiWords.find(([pattern]) => pattern.test(event.name))?.[1];
  const words = [...new Set([...latin.slice(0, 3), ...(thai ? [thai] : [])])];
  const base = (words.length ? words.join("-") : (typeWords[event.eventType] ?? "golf")).slice(0, 40).replace(/-+$/, "");
  const [year, month, day] = event.eventDate.split("-");
  const when = months[Number(month) - 1] ? `${months[Number(month) - 1]}-${year}` : null;
  const short = when ? `${base}-${when}` : base;
  const long = when ? `${base}-${Number(day)}-${when}` : base;
  const names = [short, long, ...taken.map((_, index) => `${long}-${index + 2}`), `${long}-${taken.length + 2}`];
  return names.find((name) => !taken.includes(name)) ?? short;
}

// ---------- tees per division ----------

export type TeeChoice = { color: string | null; courseId: string; courseName: string; id: string; label: string; name: string };

/** The same tee on another course: by colour, else by name; "" = the event's own tee. */
export function teeOnCourse(teeId: string, tees: TeeChoice[], courseId: string) {
  const tee = tees.find((item) => item.id === teeId);
  if (!tee) return "";
  if (tee.courseId === courseId) return teeId;
  const there = tees.filter((item) => item.courseId === courseId);
  return (there.find((item) => item.color && item.color === tee.color) ?? there.find((item) => item.name === tee.name))?.id ?? "";
}

/** หญิง plays the red tee when the course has one. */
export function usualTee(division: string, tees: TeeChoice[], courseId: string) {
  if (!/^(หญิง|สตรี|สุภาพสตรี|ladies|women)/i.test(division.trim())) return "";
  return tees.find((item) => item.courseId === courseId && (item.color === "red" || item.name.includes("แดง")))?.id ?? "";
}
