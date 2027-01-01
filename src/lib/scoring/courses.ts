// Course and tee data: reading and checking what is typed from a scorecard, shared by the browser and
// the server. The same rules are enforced in the database (golf_course_tees check constraints).

import { HOLES } from "./engine";

export const teeColors = ["black", "gold", "blue", "white", "yellow", "green", "red", "silver", "orange"] as const;
export type TeeColor = (typeof teeColors)[number];

export const teeColorLabels: Record<TeeColor, string> = {
  black: "ดำ",
  blue: "น้ำเงิน",
  gold: "ทอง",
  green: "เขียว",
  orange: "ส้ม",
  red: "แดง",
  silver: "เงิน",
  white: "ขาว",
  yellow: "เหลือง",
};

/** Swatch colours for the small dot next to a tee name (decoration only, never status). */
export const teeColorSwatch: Record<TeeColor, string> = {
  black: "#111827",
  blue: "#1D4ED8",
  gold: "#C69214",
  green: "#15803D",
  orange: "#EA580C",
  red: "#DC2626",
  silver: "#9CA3AF",
  white: "#FFFFFF",
  yellow: "#FACC15",
};

export function isTeeColor(value: unknown): value is TeeColor {
  return typeof value === "string" && (teeColors as readonly string[]).includes(value);
}

// ---------- 18 numbers, hole by hole ----------

/** A row of the scorecard; the form fields are par1..par18, si1..si18 and yards1..yards18. */
export type HoleField = "par" | "si" | "yards";

const limits: Record<HoleField, { max: number; min: number; name: string }> = {
  par: { max: 6, min: 3, name: "พาร์" },
  si: { max: HOLES, min: 1, name: "ลำดับความยาก (SI)" },
  yards: { max: 800, min: 50, name: "ระยะ" },
};

const add = (sum: number, value: number) => sum + value;

/**
 * The numbers of consecutive holes in typed or pasted text, in Thai or Arabic digits, separated by
 * spaces, commas, tabs or line breaks. Pars may be run together ("443544345"). Words are skipped, and
 * so is the total a scorecard prints after the first nine.
 */
export function readHoleNumbers(field: HoleField, text: string): number[] {
  const digits = text
    .replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50))
    .replace(/(^|\D)(\d),(?=\d{3}(?!\d))/g, "$1$2"); // the total "3,412"
  const holes: number[] = [];
  for (const token of digits.match(/\d+/g) ?? []) {
    if (field !== "si" && holes.length === 9 && Number(token) === holes.reduce(add)) continue;
    if (field === "par") holes.push(...[...token].map(Number));
    else holes.push(Number(token));
  }
  return holes.slice(0, HOLES);
}

/** What is wrong in a row: the holes to mark and one sentence. Empty holes are not wrong while typing. */
export function holeProblems(field: HoleField, values: (number | null)[]): { holes: number[]; text: string } | null {
  const { max, min, name } = limits[field];
  const holesWith = (test: (value: number) => boolean) => values.flatMap((value, index) => (value !== null && test(value) ? [index + 1] : []));
  const outside = holesWith((value) => !Number.isInteger(value) || value < min || value > max);
  const holes = [...outside];
  const parts = outside.length ? [`${name} ต้องเป็นเลข ${min}-${max} แก้หลุม ${outside.join(", ")}`] : [];
  if (field === "si") {
    const missing: number[] = [];
    for (let number = 1; number <= HOLES; number += 1) {
      const same = holesWith((value) => value === number);
      if (!same.length) missing.push(number);
      if (same.length < 2) continue;
      holes.push(...same);
      parts.push(`เลข ${number} ซ้ำที่หลุม ${same.join(" และ ")}`);
    }
    // With every hole filled the missing numbers are what belongs in the marked ones.
    if (parts.length && !values.includes(null)) parts.push(`ยังไม่ได้ใช้เลข ${missing.join(", ")}`);
  }
  return parts.length ? { holes: holes.sort((a, b) => a - b), text: parts.join(" · ") } : null;
}

export type TeeInput = {
  courseRating: number | null;
  name: string;
  pars: (number | null)[];
  slopeRating: number | null;
  strokeIndex: (number | null)[];
  /** Optional: all 18 or none. */
  yards: (number | null)[];
};

/** The first thing to correct on the tee form: the field to go to and a sentence. Null = it can be saved. */
export function teeProblem(tee: TeeInput): { field: string; message: string } | null {
  if (!tee.name.trim()) return { field: "name", message: "ตั้งชื่อที เช่น ทีขาว" };
  for (const [field, values] of [["par", tee.pars], ["si", tee.strokeIndex], ["yards", tee.yards]] as const) {
    if (field === "yards" && values.every((value) => value === null)) continue;
    const wrong = holeProblems(field, values);
    if (wrong) return { field: `${field}${wrong.holes[0]}`, message: wrong.text };
    const empty = values.indexOf(null) + 1;
    if (empty) return { field: `${field}${empty}`, message: `ใส่${limits[field].name} ให้ครบ 18 หลุม ยังขาดหลุม ${empty}${field === "yards" ? " หรือเว้นว่างทั้งแถว" : ""}` };
  }
  const { courseRating, slopeRating } = tee;
  if (courseRating !== null && !(courseRating >= 50 && courseRating <= 90)) return { field: "courseRating", message: "Course rating ต้องอยู่ระหว่าง 50-90" };
  if (slopeRating !== null && !(Number.isInteger(slopeRating) && slopeRating >= 55 && slopeRating <= 155)) {
    return { field: "slopeRating", message: "Slope rating ต้องเป็นจำนวนเต็ม 55-155" };
  }
  if ((courseRating === null) !== (slopeRating === null)) {
    return { field: courseRating === null ? "courseRating" : "slopeRating", message: "ใส่ Course rating และ Slope rating คู่กัน หรือเว้นว่างทั้งคู่" };
  }
  return null;
}

/** The tees an event plays from and which divisions play each; a division without its own plays the event's tee. */
export function teesInUse<Tee extends { archived_at: string | null; id: string }>(
  tees: Tee[],
  event: { defaultTeeId: string | null; divisionTees: Record<string, string>; divisions: string[] },
): { divisions: string[]; tee: Tee }[] {
  const standard = tees.find((tee) => tee.id === event.defaultTeeId);
  const used = new Map<Tee, string[]>();
  for (const division of event.divisions.length ? event.divisions : [""]) {
    const tee = tees.find((item) => item.id === event.divisionTees[division] && !item.archived_at) ?? standard;
    if (tee) used.set(tee, [...(used.get(tee) ?? []), ...(division ? [division] : [])]);
  }
  return [...used].map(([tee, divisions]) => ({ divisions, tee }));
}

export function sumPars(pars: number[], from = 0, to = HOLES) {
  return pars.slice(from, to).reduce((sum, value) => sum + value, 0);
}

export type TeeSummary = {
  color: string | null;
  course_rating: number | null;
  id: string;
  name: string;
  par: number[];
  slope_rating: number | null;
  stroke_index: number[];
};

/** "ทีขาว · พาร์ 72 · CR 71.2 / Slope 125" */
export function teeDescription(tee: Pick<TeeSummary, "course_rating" | "name" | "par" | "slope_rating">) {
  const parts = [tee.name, `พาร์ ${sumPars(tee.par)}`];
  if (tee.course_rating !== null && tee.slope_rating !== null) {
    parts.push(`CR ${Number(tee.course_rating).toFixed(1)} / Slope ${tee.slope_rating}`);
  }
  return parts.join(" · ");
}
