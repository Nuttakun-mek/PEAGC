/**
 * Pure helpers behind the date and time pickers of the sign-up admin (src/components/hh69/
 * admin-when.tsx): Thai read-outs of what was picked, lengths of classes and of the registration
 * window. No React, so vitest covers them.
 */

import { formatThaiDateLong, formatThaiDateShort } from "@/lib/display";

import { hh69IsDate } from "./series";

const CLOCK = /^(\d{2}):(\d{2})$/;

/** "16:30" → 990; anything else → null. */
export function hh69ClockMinutes(time: string) {
  const match = CLOCK.exec(time.slice(0, 5));
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** "16:30" + 90 → "18:00"; "" when the result would pass midnight or the time is not valid. */
export function hh69AddClock(time: string, minutes: number) {
  const start = hh69ClockMinutes(time);
  if (start === null) return "";
  const total = start + minutes;
  if (total >= 24 * 60 || total < 0) return "";
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** 90 → "1 ชม. 30 นาที", 120 → "2 ชม.", 45 → "45 นาที". */
export function hh69DurationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} นาที`;
  return rest ? `${hours} ชม. ${rest} นาที` : `${hours} ชม.`;
}

/** "2026-12-16" → "พุธ 16 ธันวาคม 2569"; "" when not a date. */
export function hh69DateReadout(date: string) {
  return hh69IsDate(date) ? formatThaiDateLong(date) : "";
}

/** "2026-12-16" → "พ. 16 ธ.ค. 69" (chips and lists); "" when not a date. */
export function hh69DateChip(date: string) {
  return hh69IsDate(date) ? formatThaiDateShort(date) : "";
}

/** "2026-12-01T09:00" (Bangkok wall time) → "อังคาร 1 ธันวาคม 2569 · 09:00 น."; "" when empty or invalid. */
export function hh69DateTimeReadout(local: string) {
  const [date = "", time = ""] = local.split("T");
  if (!hh69IsDate(date) || hh69ClockMinutes(time) === null) return "";
  return `${formatThaiDateLong(date)} · ${time.slice(0, 5)} น.`;
}

/** Milliseconds of a "YYYY-MM-DDTHH:MM" value read as Bangkok time, or null. */
function localMs(local: string) {
  const [date = "", time = ""] = local.split("T");
  if (!hh69IsDate(date) || hh69ClockMinutes(time) === null) return null;
  return Date.parse(`${date}T${time.slice(0, 5)}:00+07:00`);
}

/** "19 วัน 8 ชั่วโมง", "3 ชั่วโมง 30 นาที", "45 นาที". */
export function hh69SpanLabel(ms: number) {
  const minutes = Math.round(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  const parts = [days ? `${days} วัน` : "", hours ? `${hours} ชั่วโมง` : "", !days && rest ? `${rest} นาที` : ""].filter(Boolean);
  return parts.join(" ") || "ไม่ถึง 1 นาที";
}

export type Hh69Summary = { text: string; tone: "danger" | "info" | "neutral" };

/** One line under the "เปิดรับ / ปิดรับ" pickers saying what the window will do. */
export function hh69WindowSummary(openLocal: string, closeLocal: string): Hh69Summary {
  const open = localMs(openLocal);
  const close = localMs(closeLocal);
  if (open !== null && close !== null) {
    if (close <= open) return { text: "เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ", tone: "danger" };
    return { text: `เปิดรับ ${hh69SpanLabel(close - open)}`, tone: "info" };
  }
  if (open !== null) return { text: "เปิดรับตามเวลาที่ตั้ง แล้วเปิดไปเรื่อย ๆ จนกว่าจะปิดเอง", tone: "neutral" };
  if (close !== null) return { text: "เปิดรับทันทีเมื่อเผยแพร่ แล้วปิดเองตามเวลาที่ตั้ง", tone: "neutral" };
  return { text: "เปิดรับทันทีเมื่อเผยแพร่ และไม่ปิดเอง", tone: "neutral" };
}

/** Hours offered by the time picker (05:00–22:45 covers every class the club runs). */
export const HH69_PICKER_HOURS = Array.from({ length: 18 }, (_, index) => index + 5);
export const HH69_PICKER_MINUTES = [0, 15, 30, 45];

export function hh69Clock(hour: number, minute: number) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
