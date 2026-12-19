// In-app notification text written by the database (queue_event_reminders, lesson_slot_coach_changed
// in 20261126090000_lesson_requests_reminders.sql), mirrored here for the ?bypass=member preview of
// the inbox on /member. Keep both in step when the wording changes. Tested in samples.test.ts.
import { addDays } from "../lessons/booking";

const weekdays = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const monthsShort = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "27 พ.ย. 2569" — public._lesson_th_date(date). */
function thaiDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${monthsShort[month - 1]} ${year + 543}`;
}

export type EventReminderInput = {
  /** YYYY-MM-DD */
  eventDate: string;
  groupNo?: number | null;
  name: string;
  place?: string | null;
  startHole?: number | null;
  /** "07:12" or "07:12:00" (group tee time, else the event tee-off) */
  teeTime?: string | null;
};

/** Subject and body of the 'event_reminder' sent the evening before (same text as the SQL). */
export function eventReminderText(input: EventReminderInput) {
  const [year, month, day] = input.eventDate.split("-").map(Number);
  const weekday = weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const parts = [`วัน${weekday}ที่ ${thaiDate(input.eventDate)}`];
  if (input.teeTime) parts.push(`ออกรอบ ${input.teeTime.slice(0, 5)} น.`);
  if (input.groupNo) parts.push(`ก๊วน ${input.groupNo}${input.startHole && input.startHole !== 1 ? ` เริ่มหลุม ${input.startHole}` : ""}`);
  if (input.place?.trim()) parts.push(`ที่ ${input.place.trim()}`);
  parts.push("ถ้ามาไม่ได้ แจ้งผู้ดูแลชมรม");
  return { body: parts.join(" "), subject: `พรุ่งนี้มีกิจกรรม: ${input.name}` };
}

export type SampleNotification = { body: string; created_at: string; id: string; read_at: string | null; subject: string };

/** Inbox rows for ?bypass=member: tomorrow's event reminder and a coach change (both unread). */
export function sampleMemberNotifications(today: string): SampleNotification[] {
  const reminder = eventReminderText({ eventDate: addDays(today, 1), groupNo: 3, name: "ออกรอบประจำเดือน", place: "สนามกอล์ฟ กฟภ.", teeTime: "07:12" });
  return [
    { ...reminder, created_at: `${today}T11:00:00.000Z`, id: "sample-notification-1", read_at: null },
    {
      body: `รอบเรียน กอล์ฟพื้นฐาน วันที่ ${thaiDate(addDays(today, 3))} เวลา 16:30-17:30 น. ผู้สอนเปลี่ยนเป็น สุภาวดี แสงทอง (โปรแนน) การจองของคุณยังอยู่เหมือนเดิม`,
      created_at: `${today}T03:20:00.000Z`,
      id: "sample-notification-2",
      read_at: null,
      subject: "เปลี่ยนผู้สอน: กอล์ฟพื้นฐาน",
    },
  ];
}
