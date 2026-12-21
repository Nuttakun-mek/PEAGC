import { hh69BangkokClock } from "./admin";
import { hh69BangkokDate, hh69RoundEvery, hh69SessionDate } from "./series";
import type { Hh69Round } from "./types";

/**
 * Who is told what when staff move a learner to another group or swap two learners. Learners never
 * see each other's names (same rule as the day board), so neither text says who came or went.
 */

export type GroupChangeRound = Pick<Hh69Round, "coach" | "ends_at" | "location" | "starts_at" | "weekdays">;
export type GroupChangePerson = {
  bookingId: string;
  /** member with a login: only they can read an in-app notification */
  memberId: string | null;
  moved: boolean;
};

/** For the learner who changed groups: the new day, time, place, coach and their next class. */
export function groupMovedNotice(title: string, round: GroupChangeRound, nextStartsAt: string | null) {
  const parts = [`คุณย้ายมาเรียน${hh69RoundEvery(round)} ${hh69BangkokClock(round.starts_at)}–${hh69BangkokClock(round.ends_at)} น.`];
  if (round.location?.trim()) parts.push(`ที่ ${round.location.trim()}`);
  if (round.coach?.trim()) parts.push(`ผู้สอน ${round.coach.trim()}`);
  if (nextStartsAt) parts.push(`ครั้งถัดไป ${hh69SessionDate(hh69BangkokDate(nextStartsAt), { year: true })}`);
  parts.push("คาบที่เรียนไปแล้วยังอยู่ครบ ถ้าไม่สะดวก ติดต่อเจ้าหน้าที่ชมรม");
  return { body: parts.join(" "), subject: `เปลี่ยนกลุ่มเรียน: ${title}` };
}

/** For the learners who stay in either group. */
export function groupmatesNotice(title: string) {
  return { body: "ผู้เรียนในกลุ่มของคุณมีการเปลี่ยนแปลง วัน เวลา และผู้สอนของคุณเหมือนเดิม", subject: `คู่เรียนเปลี่ยน: ${title}` };
}

/** One entry per person: someone with places in both groups is told once, about their own move first. */
export function groupChangePeople(people: readonly GroupChangePerson[]) {
  const seen = new Set<string>();
  return [...people]
    .sort((a, b) => Number(b.moved) - Number(a.moved))
    .filter((person) => {
      const key = person.memberId ?? person.bookingId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
