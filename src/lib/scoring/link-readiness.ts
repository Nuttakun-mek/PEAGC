// Will the QR on a group's card work when they stand on the first tee? The same conditions as the
// database function score_link_open, checked beforehand on the staff page (with what to do about
// each one) and on the entrant's own page. Pure.

import { shiftDate } from "./handicap";

type LinkConditions = {
  archived: boolean;
  /** competitions.status, null before the rules are saved. */
  competitionStatus: string | null;
  eventDate: string;
  eventStatus: string;
  playerScoring: boolean;
  /** Bangkok calendar day. */
  today: string;
};

/** The links open on the event day and stay open the day after, like signed-in group scoring. */
export type LinkPhase = "early" | "open" | "over";

export function linkPhase(eventDate: string, today: string): LinkPhase {
  if (eventDate > today) return "early";
  return eventDate < shiftDate(today, -1) ? "over" : "open";
}

/** Can the group of this link keep score now? score_link_open = "ok" */
export function linkWorks(input: LinkConditions & { enabled: boolean }) {
  return (
    input.enabled &&
    !input.archived &&
    !["cancelled", "draft"].includes(input.eventStatus) &&
    linkPhase(input.eventDate, input.today) === "open" &&
    input.competitionStatus === "scoring" &&
    input.playerScoring
  );
}

export type LinkCheckInput = LinkConditions & {
  groups: number;
  linksMissing: number;
  linksOff: number;
  /** Names of players without a phone number: they cannot say who they are on the group's page. */
  playersWithoutPhone: string[];
  playersWithoutGroup: number;
};

/** Where staff fix it: a section of the scoring page, or another page of the event. */
export type LinkCheckTarget = "cards" | "event" | "groups" | "live" | "pairing" | "setup";

export type LinkProblem = {
  /** true: nobody can keep score from any QR until this is fixed. */
  blocking: boolean;
  id: string;
  target: LinkCheckTarget | null;
  text: string;
};

export function linkReadiness(input: LinkCheckInput): { phase: LinkPhase; problems: LinkProblem[]; working: boolean } {
  const phase = linkPhase(input.eventDate, input.today);
  const problems: LinkProblem[] = [];
  const add = (blocking: boolean, id: string, target: LinkCheckTarget | null, text: string) => problems.push({ blocking, id, target, text });

  if (input.archived || input.eventStatus === "cancelled") {
    add(true, "event-closed", null, "กิจกรรมนี้ยกเลิกหรือเก็บเข้าคลังแล้ว QR จึงใช้ไม่ได้");
  } else if (input.eventStatus === "draft") {
    add(true, "event-draft", "event", "กิจกรรมยังเป็นฉบับร่าง ต้องเปิดกิจกรรมก่อน QR จึงใช้ได้");
  }
  if (input.competitionStatus === null) {
    add(true, "no-rules", "setup", "ยังไม่ได้ตั้งกติกาการแข่งขัน");
  } else if (input.competitionStatus === "setup") {
    add(true, "rules-not-started", "setup", "กติกายังไม่เริ่มใช้ กด “บันทึกกติกา” อีกครั้ง");
  } else if (input.competitionStatus !== "scoring") {
    add(true, "published", "cards", "ประกาศผลแล้ว QR ของทุกก๊วนจึงปิดเอง แก้สกอร์ได้ในตารางกรอกสกอร์");
  } else if (!input.playerScoring) {
    add(true, "group-scoring-off", "live", "ยังไม่ได้เปิด “ให้ก๊วนกรอกสกอร์เอง”");
  }
  if (!input.groups) {
    add(true, "no-groups", "pairing", "ยังไม่ได้จัดก๊วน QR ออกให้ก๊วนละใบ");
  } else {
    if (input.linksMissing) {
      add(input.linksMissing === input.groups, "links-missing", "groups", `ยังไม่มี QR ${input.linksMissing} ก๊วน`);
    }
    if (input.linksOff) add(false, "links-off", "groups", `ปิด QR ไว้ ${input.linksOff} ก๊วน`);
    if (input.playersWithoutGroup) {
      add(false, "players-without-group", "pairing", `ผู้เล่น ${input.playersWithoutGroup} คนยังไม่มีก๊วน จึงยังไม่มี QR ให้กรอกสกอร์`);
    }
    if (input.playersWithoutPhone.length) {
      add(false, "players-without-phone", null, `ไม่มีเบอร์โทรในระบบ จึงเซ็นการ์ดเองไม่ได้ เจ้าหน้าที่ยืนยันแทน: ${input.playersWithoutPhone.join(", ")}`);
    }
  }
  if (phase === "over") add(true, "over", null, "เลยวันแข่งแล้ว QR ปิดเอง");
  return { phase, problems, working: phase === "open" && !problems.some((problem) => problem.blocking) };
}
