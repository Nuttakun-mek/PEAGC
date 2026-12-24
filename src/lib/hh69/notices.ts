/**
 * ประกาศถึงผู้เรียน: a notice staff send to the learners of one project (hh69.send_notice, migration
 * 20261223120000). Who gets it: the whole project, one group, or the learners of one class. Learners
 * linked to a member with a login get it in the app; the others are listed for staff to call. The
 * counting here mirrors the database so the dialog can say before sending how many each way.
 */

export const HH69_NOTICE_SUBJECT_MAX = 100;
export const HH69_NOTICE_BODY_MAX = 1000;

export type Hh69NoticeAudience = "class" | "group" | "project";

export type Hh69NoticeChoice = { audience: "project" } | { audience: "group"; roundId: string } | { audience: "class"; sessionId: string };

/** One active learner (booking) of the project. */
export type Hh69NoticeTarget = {
  bookingId: string;
  /** the member who gets it in the app; null = staff must call */
  memberId: string | null;
  /** the same person with two bookings (two groups) is one person: their employee code */
  person: string;
  roundId: string;
};

/** A class that can be chosen, with the bookings that hold a place in it (cancelled seats left out). */
export type Hh69NoticeClass = { bookingIds: string[]; id: string; label: string; roundId: string | null; startsAt: string };

export type Hh69NoticeCount = { inApp: number; notLinked: number; people: number };

/** Employee code as the database compares it (lower case, no spaces around). */
export function hh69NoticePerson(empId: string) {
  return empId.trim().toLowerCase();
}

/** The learners a notice would go to. */
export function hh69NoticeTargetsFor(targets: readonly Hh69NoticeTarget[], classes: readonly Hh69NoticeClass[], choice: Hh69NoticeChoice | null) {
  if (!choice) return [];
  if (choice.audience === "project") return [...targets];
  if (choice.audience === "group") return targets.filter((target) => target.roundId === choice.roundId);
  const seated = new Set(classes.find((item) => item.id === choice.sessionId)?.bookingIds ?? []);
  return targets.filter((target) => seated.has(target.bookingId));
}

/**
 * How many get it in the app (members, once each) and how many people staff must call (no booking of
 * theirs in the audience reaches a member).
 */
export function hh69NoticeCount(targets: readonly Hh69NoticeTarget[], classes: readonly Hh69NoticeClass[], choice: Hh69NoticeChoice | null): Hh69NoticeCount {
  const chosen = hh69NoticeTargetsFor(targets, classes, choice);
  const members = new Set<string>();
  const reached = new Set<string>();
  const people = new Set<string>();
  for (const target of chosen) {
    people.add(target.person);
    if (target.memberId) {
      members.add(target.memberId);
      reached.add(target.person);
    }
  }
  return { inApp: members.size, notLinked: [...people].filter((person) => !reached.has(person)).length, people: people.size };
}

/** The choice from the form fields (audience, roundId, sessionId); null when it is not complete. */
export function hh69NoticeChoice(audience: string, roundId: string, sessionId: string): Hh69NoticeChoice | null {
  if (audience === "project") return { audience };
  if (audience === "group") return roundId ? { audience, roundId } : null;
  if (audience === "class") return sessionId ? { audience, sessionId } : null;
  return null;
}

/** Subject and body as they will be sent (trimmed, line endings as \n), or the status key of what is wrong. */
export function hh69ParseNotice(subject: string, body: string): { body: string; subject: string } | { status: string } {
  const cleanSubject = subject.replace(/\s+/g, " ").trim();
  const cleanBody = body.replace(/\r\n?/g, "\n").trim();
  if (!cleanSubject) return { status: "notice-subject-missing" };
  if (!cleanBody) return { status: "notice-body-missing" };
  if ([...cleanSubject].length > HH69_NOTICE_SUBJECT_MAX || [...cleanBody].length > HH69_NOTICE_BODY_MAX) return { status: "notice-too-long" };
  return { body: cleanBody, subject: cleanSubject };
}

/** "ในแอป 3 คน · ต้องโทรแจ้ง 1 คน" style summary of a count, in words. */
export function hh69NoticeCountText(count: Pick<Hh69NoticeCount, "inApp" | "notLinked">) {
  const parts = [`ได้รับในแอป ${count.inApp} คน`];
  if (count.notLinked) parts.push(`ต้องโทรแจ้งเอง ${count.notLinked} คน`);
  return parts.join(" · ");
}

export const hh69NoticeAudienceNames: Record<Hh69NoticeAudience, string> = {
  class: "ผู้เรียนในคาบเดียว",
  group: "กลุ่มเดียว",
  project: "ทั้งโครงการ",
};

/** Status key after hh69.send_notice answered with an error. */
export function hh69NoticeFailure(message: string | null | undefined) {
  switch (message) {
    case "FORBIDDEN":
      return "forbidden";
    case "NO_LEARNERS":
      return "notice-no-learners";
    case "SUBJECT_INVALID":
    case "BODY_INVALID":
      return "notice-too-long";
    case "AUDIENCE_INVALID":
      return "notice-audience-missing";
    default:
      return "notice-failed";
  }
}

const noticeMessages: Record<string, string> = {
  "notice-audience-missing": "เลือกว่าจะส่งถึงใคร (กลุ่มหรือคาบ) ก่อนส่ง",
  "notice-body-missing": "กรุณาใส่ข้อความประกาศ",
  "notice-failed": "ส่งประกาศไม่สำเร็จ ลองอีกครั้ง",
  "notice-no-learners": "ไม่มีผู้เรียนในกลุ่มหรือคาบที่เลือก ยังไม่ได้ส่งประกาศ",
  "notice-subject-missing": "กรุณาใส่หัวข้อประกาศ",
  "notice-too-long": `หัวข้อยาวได้ไม่เกิน ${HH69_NOTICE_SUBJECT_MAX} ตัวอักษร ข้อความไม่เกิน ${HH69_NOTICE_BODY_MAX.toLocaleString("en-US")} ตัวอักษร`,
};

function sentCounts(status: string) {
  const match = /^notice-(sent|duplicate):(\d+)\/(\d+)$/.exec(status);
  return match ? { duplicate: match[1] === "duplicate", inApp: Number(match[2]), notLinked: Number(match[3]) } : null;
}

/** Banner text for the notice statuses (?status=notice-…), or null for any other status. */
export function hh69NoticeStatusText(status: string) {
  if (noticeMessages[status]) return noticeMessages[status];
  const sent = sentCounts(status);
  if (!sent) return null;
  if (sent.duplicate) return "ประกาศนี้ส่งไปแล้ว ระบบไม่ส่งซ้ำ";
  const call = sent.notLinked ? ` อีก ${sent.notLinked} คนยังไม่ได้จับคู่กับบัญชีสมาชิก ต้องโทรแจ้งเอง (รายชื่ออยู่ที่ประกาศถึงผู้เรียน)` : "";
  return `ส่งประกาศแล้ว ได้รับในแอป ${sent.inApp} คน${call}`;
}

/** Tone of those banners: someone still to call stays amber on screen; null for any other status. */
export function hh69NoticeStatusTone(status: string): "error" | "success" | "warning" | null {
  if (noticeMessages[status]) return "error";
  const sent = sentCounts(status);
  if (!sent) return null;
  return sent.duplicate || sent.notLinked ? "warning" : "success";
}
