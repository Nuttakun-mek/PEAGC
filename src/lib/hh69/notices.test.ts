import { describe, expect, it } from "vitest";

import { hh69AdminStatusText, hh69AdminStatusTone } from "./admin";
import {
  HH69_NOTICE_BODY_MAX,
  HH69_NOTICE_SUBJECT_MAX,
  type Hh69NoticeClass,
  type Hh69NoticeTarget,
  hh69NoticeChoice,
  hh69NoticeCount,
  hh69NoticeCountText,
  hh69NoticeFailure,
  hh69NoticePerson,
  hh69NoticeTargetsFor,
  hh69ParseNotice,
} from "./notices";

// Group A: b1 (member m1), b2 (not linked), b3 (not linked). Group B: b4 = same person as b1 with a
// second booking, b5 (member m2), b6 (not linked) and b7 = same person as b6.
const targets: Hh69NoticeTarget[] = [
  { bookingId: "b1", memberId: "m1", person: "e1", roundId: "A" },
  { bookingId: "b2", memberId: null, person: "e2", roundId: "A" },
  { bookingId: "b3", memberId: null, person: "e3", roundId: "A" },
  { bookingId: "b4", memberId: "m1", person: "e1", roundId: "B" },
  { bookingId: "b5", memberId: "m2", person: "e5", roundId: "B" },
  { bookingId: "b6", memberId: null, person: "e6", roundId: "B" },
  { bookingId: "b7", memberId: null, person: "e6", roundId: "C" },
];
const classes: Hh69NoticeClass[] = [
  { bookingIds: ["b1", "b2"], id: "s1", label: "จ. 5 ม.ค. 17:00 น. · ครั้งที่ 1", roundId: "A", startsAt: "2027-01-05T10:00:00Z" },
  { bookingIds: [], id: "s2", label: "คาบชดเชย", roundId: null, startsAt: "2027-01-06T10:00:00Z" },
];

describe("who a notice goes to", () => {
  it("the whole project: each member once in the app, each unlinked person once to call", () => {
    expect(hh69NoticeCount(targets, classes, { audience: "project" })).toEqual({ inApp: 2, notLinked: 3, people: 5 });
  });

  it("one group", () => {
    expect(hh69NoticeCount(targets, classes, { audience: "group", roundId: "A" })).toEqual({ inApp: 1, notLinked: 2, people: 3 });
    expect(hh69NoticeCount(targets, classes, { audience: "group", roundId: "B" })).toEqual({ inApp: 2, notLinked: 1, people: 3 });
    expect(hh69NoticeCount(targets, classes, { audience: "group", roundId: "nope" })).toEqual({ inApp: 0, notLinked: 0, people: 0 });
  });

  it("one class: only the learners holding a place in it", () => {
    expect(hh69NoticeTargetsFor(targets, classes, { audience: "class", sessionId: "s1" }).map((target) => target.bookingId)).toEqual(["b1", "b2"]);
    expect(hh69NoticeCount(targets, classes, { audience: "class", sessionId: "s1" })).toEqual({ inApp: 1, notLinked: 1, people: 2 });
    expect(hh69NoticeCount(targets, classes, { audience: "class", sessionId: "s2" }).people).toBe(0);
  });

  it("a person reached in the app through one booking is not on the call list for the other", () => {
    const mixed: Hh69NoticeTarget[] = [
      { bookingId: "x1", memberId: "m9", person: "e9", roundId: "A" },
      { bookingId: "x2", memberId: null, person: "e9", roundId: "B" },
    ];
    expect(hh69NoticeCount(mixed, [], { audience: "project" })).toEqual({ inApp: 1, notLinked: 0, people: 1 });
  });

  it("nothing chosen yet counts nobody", () => {
    expect(hh69NoticeCount(targets, classes, null)).toEqual({ inApp: 0, notLinked: 0, people: 0 });
  });

  it("reads the choice from the form", () => {
    expect(hh69NoticeChoice("project", "", "")).toEqual({ audience: "project" });
    expect(hh69NoticeChoice("group", "", "")).toBeNull();
    expect(hh69NoticeChoice("group", "A", "")).toEqual({ audience: "group", roundId: "A" });
    expect(hh69NoticeChoice("class", "", "s1")).toEqual({ audience: "class", sessionId: "s1" });
    expect(hh69NoticeChoice("club", "A", "s1")).toBeNull();
  });

  it("compares employee codes as the database does", () => {
    expect(hh69NoticePerson(" AB123 ")).toBe("ab123");
  });
});

describe("the notice text", () => {
  it("is trimmed, with one kind of line ending", () => {
    expect(hh69ParseNotice("  เปลี่ยน   สนาม ", "บรรทัดหนึ่ง\r\nบรรทัดสอง\n")).toEqual({ body: "บรรทัดหนึ่ง\nบรรทัดสอง", subject: "เปลี่ยน สนาม" });
  });

  it("needs a subject and a body, within the limits", () => {
    expect(hh69ParseNotice(" ", "x")).toEqual({ status: "notice-subject-missing" });
    expect(hh69ParseNotice("x", "\n ")).toEqual({ status: "notice-body-missing" });
    expect(hh69ParseNotice("ก".repeat(HH69_NOTICE_SUBJECT_MAX), "ข".repeat(HH69_NOTICE_BODY_MAX))).not.toHaveProperty("status");
    expect(hh69ParseNotice("ก".repeat(HH69_NOTICE_SUBJECT_MAX + 1), "x")).toEqual({ status: "notice-too-long" });
    expect(hh69ParseNotice("x", "ข".repeat(HH69_NOTICE_BODY_MAX + 1))).toEqual({ status: "notice-too-long" });
  });

  it("says the counts in words", () => {
    expect(hh69NoticeCountText({ inApp: 3, notLinked: 0 })).toBe("ได้รับในแอป 3 คน");
    expect(hh69NoticeCountText({ inApp: 3, notLinked: 2 })).toBe("ได้รับในแอป 3 คน · ต้องโทรแจ้งเอง 2 คน");
  });
});

describe("the banner after sending", () => {
  it("everyone in the app: green", () => {
    expect(hh69AdminStatusText("notice-sent:4/0")).toBe("ส่งประกาศแล้ว ได้รับในแอป 4 คน");
    expect(hh69AdminStatusTone("notice-sent:4/0")).toBe("success");
  });

  it("someone to call: amber, and says how many", () => {
    expect(hh69AdminStatusText("notice-sent:2/3")).toContain("อีก 3 คนยังไม่ได้จับคู่กับบัญชีสมาชิก ต้องโทรแจ้งเอง");
    expect(hh69AdminStatusTone("notice-sent:2/3")).toBe("warning");
  });

  it("a double tap: sent once, said so", () => {
    expect(hh69AdminStatusText("notice-duplicate:2/0")).toBe("ประกาศนี้ส่งไปแล้ว ระบบไม่ส่งซ้ำ");
    expect(hh69AdminStatusTone("notice-duplicate:2/0")).toBe("warning");
  });

  it("errors from the database map to their own messages", () => {
    expect(hh69NoticeFailure("NO_LEARNERS")).toBe("notice-no-learners");
    expect(hh69NoticeFailure("FORBIDDEN")).toBe("forbidden");
    expect(hh69NoticeFailure("BODY_INVALID")).toBe("notice-too-long");
    expect(hh69NoticeFailure("something else")).toBe("notice-failed");
    expect(hh69AdminStatusText("notice-no-learners")).toBe("ไม่มีผู้เรียนในกลุ่มหรือคาบที่เลือก ยังไม่ได้ส่งประกาศ");
    expect(hh69AdminStatusTone("notice-no-learners")).toBe("error");
    expect(hh69AdminStatusText("notice-sent:x/y")).toBeNull();
  });
});
