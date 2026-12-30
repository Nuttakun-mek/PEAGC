import { logDbError } from "@/lib/supabase/errors";

import { hh69SchemaMissing } from "./admin";
import type { Hh69Db } from "./admin-data";
import type { MoveScope } from "./self-service";
import { HH69_CHECKIN_MINUTES } from "./session-plan";

/**
 * What learners may do themselves in one project, and when check-in opens (migration
 * 20261222090000): staff set it on the project's settings page. Read apart from the project itself,
 * so the other pages keep working on a database without these columns.
 */

export type LearnerRules = {
  announce_free_places: boolean;
  announce_new_classes: boolean;
  cancel_cutoff_hours: number;
  checkin_open_minutes: number;
  makeup_self_book_enabled: boolean;
  max_waits: number;
  move_cutoff_hours: number;
  move_scope: MoveScope;
  self_cancel_enabled: boolean;
  self_move_enabled: boolean;
  waitlist_auto_hours: number;
  waitlist_enabled: boolean;
};

export type RuleRound = { ends_at: string; id: string; move_set: number | null; starts_at: string; weekdays: number[] | null };

/** missing: the database does not have the columns yet; failed: it could not be read. */
export type LoadedLearnerRules = { rounds: RuleRound[]; rules: LearnerRules; state: "ok" } | { state: "failed" | "missing" };

export type RuleNumber = "cancel_cutoff_hours" | "checkin_open_minutes" | "max_waits" | "move_cutoff_hours" | "waitlist_auto_hours";
export type RuleSwitch = "announce_free_places" | "announce_new_classes" | "makeup_self_book_enabled" | "self_cancel_enabled" | "self_move_enabled" | "waitlist_enabled";

/** Same limits as the check constraints of hh69.cohorts. */
export const ruleNumbers: Record<RuleNumber, { label: string; max: number; min: number; unit: string }> = {
  cancel_cutoff_hours: { label: "ยกเลิกแล้วได้สิทธิ์คืน ก่อนเรียนอย่างน้อย", max: 168, min: 0, unit: "ชม." },
  checkin_open_minutes: { label: "เช็กชื่อได้ก่อนเริ่มคาบ", max: 1440, min: 0, unit: "นาที" },
  max_waits: { label: "รอคิวพร้อมกันได้ไม่เกิน", max: 20, min: 1, unit: "คิว" },
  move_cutoff_hours: { label: "ย้ายกลุ่มเองได้ ก่อนเรียนอย่างน้อย", max: 336, min: 0, unit: "ชม." },
  waitlist_auto_hours: { label: "ระบบจัดที่ในคาบให้เอง ก่อนเรียนอย่างน้อย", max: 168, min: 0, unit: "ชม." },
};

export const moveScopes: readonly MoveScope[] = ["same_period", "project", "chosen"];

export const MAX_MOVE_SET = 20;

/** What a project has until staff change it. */
export const defaultLearnerRules: LearnerRules = {
  announce_free_places: false,
  announce_new_classes: false,
  cancel_cutoff_hours: 12,
  checkin_open_minutes: HH69_CHECKIN_MINUTES,
  makeup_self_book_enabled: false,
  max_waits: 2,
  move_cutoff_hours: 24,
  move_scope: "same_period",
  self_cancel_enabled: false,
  self_move_enabled: false,
  waitlist_auto_hours: 2,
  waitlist_enabled: false,
};

const RULE_COLUMNS = Object.keys(defaultLearnerRules).join(", ");

type Answer<T> = { status: string } | { value: T };

/** A whole number within the limits, or null. */
function wholeNumber(value: FormDataEntryValue | null, min: number, max: number) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,5}$/.test(text)) return null;
  const number = Number(text);
  return number >= min && number <= max ? number : null;
}

/** The posted section → the columns to save, or the status key of the first thing that is wrong. */
export function parseLearnerRules(form: FormData): Answer<LearnerRules> {
  const scope = moveScopes.find((key) => key === form.get("move_scope"));
  if (!scope) return { status: "rules-move_scope" };
  const value: LearnerRules = {
    ...defaultLearnerRules,
    announce_free_places: form.get("announce_free_places") === "on",
    announce_new_classes: form.get("announce_new_classes") === "on",
    makeup_self_book_enabled: form.get("makeup_self_book_enabled") === "on",
    move_scope: scope,
    self_cancel_enabled: form.get("self_cancel_enabled") === "on",
    self_move_enabled: form.get("self_move_enabled") === "on",
    waitlist_enabled: form.get("waitlist_enabled") === "on",
  };
  for (const key of Object.keys(ruleNumbers) as RuleNumber[]) {
    const number = wholeNumber(form.get(key), ruleNumbers[key].min, ruleNumbers[key].max);
    if (number === null) return { status: `rules-${key}` };
    value[key] = number;
  }
  return { value };
}

export const moveSetField = (roundId: string) => `move_set:${roundId}`;

/**
 * The groups whose set changes, by their new set (null = learners may not move there). A group the
 * form did not hold (added meanwhile) keeps what it has.
 */
export function changedMoveSets(form: FormData, rounds: readonly Pick<RuleRound, "id" | "move_set">[]): Answer<Map<number | null, string[]>> {
  const value = new Map<number | null, string[]>();
  for (const round of rounds) {
    const posted = form.get(moveSetField(round.id));
    if (posted === null) continue;
    const set = posted === "" ? null : wholeNumber(posted, 1, MAX_MOVE_SET);
    if (posted !== "" && set === null) return { status: "rules-move_set" };
    if (set !== round.move_set) value.set(set, [...(value.get(set) ?? []), round.id]);
  }
  return { value };
}

/** Whether any two groups share a set: without that, "chosen" lets nobody move. */
export function hasMovePair(rounds: readonly Pick<RuleRound, "move_set">[]) {
  const sets = rounds.flatMap((round) => (round.move_set === null ? [] : [round.move_set]));
  return new Set(sets).size < sets.length;
}

/** Thai text of a "rules-…" status, or null when the status is not about this section. */
export function learnerRulesMessage(status: string | null | undefined): { text: string; tone: "error" | "success" } | null {
  if (!status?.startsWith("rules-")) return null;
  const key = status.slice("rules-".length);
  if (key === "saved") return { text: "บันทึกกติกาสำหรับผู้เรียนแล้ว มีผลทันที", tone: "success" };
  if (key === "move_scope") return { text: "เลือกว่าผู้เรียนย้ายไปกลุ่มไหนได้", tone: "error" };
  if (key === "move_set") return { text: `ชุดที่ย้ายหากันได้ต้องเป็น 1–${MAX_MOVE_SET} หรือ "ไม่ให้ย้าย"`, tone: "error" };
  if (Object.hasOwn(ruleNumbers, key)) {
    const { label, max, min, unit } = ruleNumbers[key as RuleNumber];
    return { text: `ยังไม่ได้บันทึก "${label}" ต้องเป็นจำนวนเต็ม ${min}–${max} ${unit}`, tone: "error" };
  }
  return { text: "บันทึกกติกาไม่สำเร็จ ตรวจค่าในหน้านี้แล้วบันทึกอีกครั้ง", tone: "error" };
}

/** The rules of one project with its groups, for the settings page and its save. */
export async function loadLearnerRules(db: Hh69Db, cohortId: string): Promise<LoadedLearnerRules> {
  const [cohort, rounds] = await Promise.all([
    db.from("cohorts").select(RULE_COLUMNS).eq("id", cohortId).maybeSingle(),
    db.from("rounds").select("id, starts_at, ends_at, weekdays, move_set").eq("cohort_id", cohortId).order("starts_at").order("id").limit(1000),
  ]);
  const error = cohort.error ?? rounds.error;
  if (error || !cohort.data) {
    if (hh69SchemaMissing(error)) return { state: "missing" };
    logDbError("hh69.learner_rules", error);
    return { state: "failed" };
  }
  return { rounds: (rounds.data ?? []) as RuleRound[], rules: cohort.data as unknown as LearnerRules, state: "ok" };
}

/** Carried by each class of the day board; missing = the usual time. */
export type WithCheckinMinutes = { checkin_open_minutes?: number };

/**
 * How many minutes before a class check-in opens, by project. A project that cannot be read (or a
 * database without the column) is left out: hh69CanMarkAttendance then uses its default.
 */
export async function loadCheckinMinutes(db: Hh69Db, cohortIds: Iterable<string>): Promise<Map<string, number>> {
  const ids = [...new Set(cohortIds)];
  if (!ids.length) return new Map();
  const { data, error } = await db.rpc("checkin_minutes", { cohort_ids: ids });
  if (error && !hh69SchemaMissing(error)) logDbError("hh69.checkin_minutes", error);
  return new Map(((data ?? []) as { checkin_open_minutes: number; id: string }[]).map((row) => [row.id, row.checkin_open_minutes]));
}
