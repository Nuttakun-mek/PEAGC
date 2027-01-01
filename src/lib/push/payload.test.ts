import { describe, expect, it } from "vitest";

import { dispatchId, parseSubscription, pushDeviceGone, pushPayload, pushUrl } from "./payload";

describe("pushPayload", () => {
  it("shows the subject and a short body, and opens the inbox", () => {
    const payload = pushPayload({ body: "คาบวันเสาร์\nย้ายไป 10:00   น.", notification_type: "lesson_update", subject: "คาบเรียนเปลี่ยนเวลา" }, "n1");
    expect(payload).toEqual({ body: "คาบวันเสาร์ ย้ายไป 10:00 น.", tag: "lesson_update:n1", title: "คาบเรียนเปลี่ยนเวลา", url: "/member#inbox" });
    expect(pushPayload({ body: "ก".repeat(300), notification_type: "x", subject: "" }, "n2").body).toHaveLength(160);
    expect(pushPayload({ body: null, notification_type: "x", subject: null }, "n3").title).toBe("ชมรมกอล์ฟ PEA มีแจ้งเตือนใหม่");
  });
});

describe("pushUrl", () => {
  it("opens the notification's own member page, nothing else", () => {
    expect(pushPayload({ body: "x", link: "/member/classes/move#open-b1", notification_type: "lesson_offer", subject: "s" }, "n").url).toBe("/member/classes/move#open-b1");
    expect(pushUrl("/member#project-lessons")).toBe("/member#project-lessons");
    expect(pushUrl("/member")).toBe("/member");
    for (const bad of [null, undefined, "", "https://evil.test/member", "//evil.test/member", "/member//evil.test", "/admin/enroll/x", "/memberx", "/member/<script>", "javascript:alert(1)"]) {
      expect(pushUrl(bad)).toBe("/member#inbox");
    }
  });
});

describe("dispatch input", () => {
  it("takes only a uuid", () => {
    expect(dispatchId({ id: "0D5B7E1C-4A1B-4C2D-8E3F-123456789ABC" })).toBe("0d5b7e1c-4a1b-4c2d-8e3f-123456789abc");
    expect(dispatchId({ id: "1; drop table" })).toBeNull();
    expect(dispatchId(null)).toBeNull();
    expect(pushDeviceGone(410)).toBe(true);
    expect(pushDeviceGone(500)).toBe(false);
  });
});

describe("parseSubscription", () => {
  const keys = { auth: "a".repeat(22), p256dh: "B".repeat(87) };
  it("accepts a browser subscription over https only", () => {
    expect(parseSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys })).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", ...keys });
    expect(parseSubscription({ endpoint: "http://evil.test/x", keys })).toBeNull();
    expect(parseSubscription({ endpoint: "https://ok.test/x", keys: { auth: "a", p256dh: "B".repeat(87) } })).toBeNull();
    expect(parseSubscription({ endpoint: "https://ok.test/x", keys: { auth: "a".repeat(22), p256dh: "<script>".repeat(10) } })).toBeNull();
  });
});
