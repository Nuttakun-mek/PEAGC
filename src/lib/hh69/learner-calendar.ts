/**
 * The member's own calendar link ("เพิ่มคาบเรียนลงปฏิทินในมือถือ"): what public.calendar_feed(token)
 * returns (migration 20261223110000) turned into iCalendar events, and the links a phone opens.
 * Pure, so the route and the page share it and it is unit-tested.
 */

import type { IcsEvent } from "@/lib/ics";

/** One entry of calendar_feed(token).items. */
export type CalendarFeedItem = {
  class_kind: string | null;
  class_no: number | null;
  coach: string | null;
  ends_at: string;
  extra: boolean | null;
  place: string | null;
  /** club rounds: the course name */
  program: string | null;
  source: "club" | "project";
  starts_at: string;
  state: "cancelled" | "confirmed" | "tentative";
  /** project title, or the club round's title */
  title: string;
  uid: string;
};

/** A token as the database makes it: 64 hex characters. */
export const CALENDAR_TOKEN = /^[0-9a-f]{64}$/;

/** How often calendar apps are asked to fetch the link again, and how long a response may be reused. */
export const CALENDAR_REFRESH_MINUTES = 60;
export const CALENDAR_CACHE_SECONDS = 300;

export const CALENDAR_NAME = "คาบเรียนกอล์ฟ ชมรมกอล์ฟ PEA";

const BANGKOK_OFFSET_MS = 7 * 3_600_000;

/** "2026-12-24T02:00:00+00:00" → { date: "2026-12-24", time: "09:00" } on Bangkok's clock (no summer time). */
export function bangkokParts(iso: string) {
  const at = new Date(Date.parse(iso) + BANGKOK_OFFSET_MS).toISOString();
  return { date: at.slice(0, 10), time: at.slice(11, 16) };
}

/** The token from the last part of the link: "<token>" or "<token>.ics"; null when it is not one. */
export function calendarTokenFromPath(segment: string) {
  const token = segment.toLowerCase().replace(/\.ics$/, "");
  return CALENDAR_TOKEN.test(token) ? token : null;
}

/** The address calendar apps fetch, its webcal:// twin (iPhone opens "subscribe"), and Google Calendar's add page. */
export function calendarLinks(origin: string, token: string) {
  const https = `${origin.replace(/\/$/, "")}/api/calendar/feed/${token}.ics`;
  const webcal = https.replace(/^https?:/, "webcal:");
  return { google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`, https, webcal };
}

function classLabel(item: CalendarFeedItem) {
  if (item.source !== "project") return "";
  if (item.extra) return " (คาบพิเศษ)";
  if (item.class_kind === "makeup") return " (คาบชดเชย)";
  return "";
}

/** Feed entries → calendar events, cancelled ones marked so a subscribed calendar takes them off. */
export function calendarFeedEvents(items: readonly CalendarFeedItem[], origin: string): IcsEvent[] {
  const page = `${origin.replace(/\/$/, "")}/member/lessons`;
  return items
    .filter((item) => item.uid && Number.isFinite(Date.parse(item.starts_at)) && Number.isFinite(Date.parse(item.ends_at)))
    .map((item) => {
      const start = bangkokParts(item.starts_at);
      const end = bangkokParts(item.ends_at);
      const name = item.source === "club" ? item.program?.trim() || item.title : item.title;
      const prefix = item.state === "cancelled" ? "ยกเลิก: " : item.state === "tentative" ? "คิวสำรอง: " : "";
      const details = [
        item.source === "club" && item.program && item.program !== item.title ? `รอบ ${item.title}` : null,
        item.coach ? `ผู้สอน ${item.coach}` : null,
        item.state === "cancelled" ? "คาบนี้ยกเลิกแล้ว" : null,
        item.state === "tentative" ? "อยู่ในคิวสำรอง ยังไม่ได้ที่นั่ง" : null,
        `รายละเอียด ${page}`,
      ].filter(Boolean);
      return {
        date: start.date,
        description: details.join("\n"),
        // A class past midnight is not expected; keep the end on the start day's clock anyway.
        endTime: end.date === start.date ? end.time : "23:59",
        location: item.place,
        startTime: start.time,
        status: item.state === "cancelled" ? "CANCELLED" : item.state === "tentative" ? "TENTATIVE" : "CONFIRMED",
        title: `${prefix}เรียนกอล์ฟ: ${name}${classLabel(item)}`,
        uid: item.uid,
        url: page,
      } satisfies IcsEvent;
    });
}
