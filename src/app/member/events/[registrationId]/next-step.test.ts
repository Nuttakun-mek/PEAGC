import { describe, expect, it } from "vitest";

import type { EntrySituation } from "@/lib/entries/state";

import { type StepFacts, nextStep } from "./next-step";

const facts: StepFacts = {
  cardVerified: false,
  checkedIn: false,
  correctHref: "/api/member/entry/r1",
  enterHref: "/apply/club-team",
  entryOpen: true,
  fee: 500,
  group: null,
  onForm: true,
  payment: "none",
  queuePlace: null,
  reason: null,
  refund: null,
  resultsExpected: true,
  scoreHref: "/member/scoring?event=e1",
  scoring: null,
  today: false,
};
const group = { no: 3, startHole: 10, teeTime: "07:20:00" };
const step = (situation: EntrySituation, change: Partial<StepFacts> = {}) => nextStep(situation, { ...facts, ...change });

describe("before the day", () => {
  it("says what the club is checking, and that nothing is left to do", () => {
    expect(step("review", { payment: "review" }).title).toBe("ชมรมกำลังตรวจใบสมัครและยอดเงิน");
    expect(step("review").title).toBe("ชมรมกำลังตรวจใบสมัคร");
    expect(step("slip_review", { payment: "review" }).title).toContain("กำลังตรวจยอดเงิน");
    expect(step("review").action).toBeUndefined();
  });

  it("form entries pay on this page, one-press entries on the member page", () => {
    expect(step("pay")).toMatchObject({ text: ["โอนแล้วแนบสลิปที่หัวข้อชำระเงินด้านล่าง"], title: "เหลือชำระค่าสมัคร 500 บาท" });
    expect(step("pay").action).toBeUndefined();
    expect(step("pay_again").action).toBeUndefined();
    expect(step("pay", { onForm: false }).action).toEqual({ href: "/member#todo", label: "ไปแนบสลิป" });
    expect(step("pay_again", { onForm: false }).action).toEqual({ href: "/member#todo", label: "แนบสลิปใหม่" });
  });

  it("an entry sent back shows the reason and the way to correct it", () => {
    const returned = step("returned", { reason: "เลขสมาชิกสมาคมไม่ครบ" });
    expect(returned.text[0]).toBe("เลขสมาชิกสมาคมไม่ครบ");
    expect(returned.action).toEqual({ href: "/api/member/entry/r1", label: "แก้ไขใบสมัคร" });
  });

  it("shows the place in the queue when it is known", () => {
    expect(step("waitlist", { queuePlace: 2 }).title).toBe("อยู่ในคิวสำรอง คิวที่ 2");
    expect(step("waitlist").title).toBe("อยู่ในคิวสำรอง");
  });

  it("group, tee time and starting hole once the pairings are out", () => {
    expect(step("draw").title).toBe("สมัครเรียบร้อย รอจัดก๊วน");
    expect(step("ready", { group })).toMatchObject({ text: ["เริ่มหลุม 10 · เช็กอินกับเจ้าหน้าที่ก่อนออกตัว"], title: "จัดก๊วนแล้ว ก๊วน 3 ออกตัว 07:20 น." });
    expect(step("ready", { group: { ...group, teeTime: null } }).title).toBe("จัดก๊วนแล้ว ก๊วน 3");
  });
});

describe("the day itself", () => {
  it("offers the score page while scores are taken", () => {
    const playing = step("playing", { group, scoring: "mine", today: true });
    expect(playing).toEqual({ action: { href: "/member/scoring?event=e1", label: "ลงสกอร์" }, text: ["ก๊วน 3 ออกตัว 07:20 น. · เริ่มหลุม 10"], title: "วันนี้ลงสกอร์ได้แล้ว", tone: "success" });
  });

  it("somebody else keeps score for the group: the player only looks at the card", () => {
    expect(step("playing", { group, scoring: "named", today: true }).action?.label).toBe("ดูการ์ดของฉัน");
  });

  it("scoring wins over a missing slip, which is still mentioned", () => {
    const unpaid = step("pay", { scoring: "mine", today: true });
    expect(unpaid.action?.label).toBe("ลงสกอร์");
    expect(unpaid.text).toEqual(["ยังไม่ได้ชำระค่าสมัคร"]);
  });

  it("no scoring on the phone: check-in and the starting hole", () => {
    expect(step("playing", { group, today: true }).text).toEqual(["เริ่มหลุม 10 · เช็กอินกับเจ้าหน้าที่ก่อนออกตัว"]);
    expect(step("playing", { checkedIn: true, group, today: true }).text).toEqual(["เริ่มหลุม 10 · เช็กอินแล้ว"]);
    expect(step("draw", { today: true }).title).toBe("วันนี้แข่ง");
  });

  it("does not send somebody to the score page who cannot play or has finished", () => {
    expect(step("waitlist", { scoring: "mine", today: true }).title).toBe("อยู่ในคิวสำรอง");
    expect(step("awaiting_results", { cardVerified: true, scoring: "mine", today: true })).toMatchObject({ title: "การ์ดของคุณยืนยันแล้ว รอประกาศผล" });
  });
});

describe("afterwards", () => {
  it("a card can be finished until the end of the next day", () => {
    expect(step("awaiting_results", { scoring: "mine" })).toMatchObject({ action: { label: "เปิดการ์ด" }, title: "แข่งจบแล้ว การ์ดของคุณยังไม่ยืนยัน" });
  });

  it("promises results only when there will be some", () => {
    expect(step("awaiting_results").title).toBe("แข่งจบแล้ว รอประกาศผล");
    expect(step("awaiting_results", { resultsExpected: false })).toEqual({ text: [], title: "กิจกรรมนี้จบแล้ว", tone: "neutral" });
  });

  it("says that money comes back, and does not offer to enter again then", () => {
    expect(step("event_cancelled", { refund: "due" }).text).toEqual(["ชมรมจะคืนค่าสมัครที่โอนมาแล้ว"]);
    expect(step("rejected", { reason: "ไม่ใช่สมาชิกสมาคม", refund: "done" }).text).toEqual(["เหตุผล: ไม่ใช่สมาชิกสมาคม", "ชมรมคืนค่าสมัครแล้ว"]);
    expect(step("withdrawn").action).toEqual({ href: "/apply/club-team", label: "สมัครใหม่" });
    expect(step("withdrawn", { refund: "due" }).action).toBeUndefined();
    expect(step("withdrawn", { entryOpen: false })).toEqual({ text: [], title: "ยกเลิกการสมัครแล้ว", tone: "neutral" });
  });
});
