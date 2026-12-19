import { describe, expect, it } from "vitest";

import { eventReminderText, sampleMemberNotifications } from "./samples";

describe("event reminder text", () => {
  it("matches the database wording", () => {
    expect(
      eventReminderText({ eventDate: "2026-11-27", groupNo: 2, name: "ออกรอบประจำเดือน", place: "สนามกอล์ฟ กฟภ.", startHole: 10, teeTime: "07:12:00" }),
    ).toEqual({
      body: "วันศุกร์ที่ 27 พ.ย. 2569 ออกรอบ 07:12 น. ก๊วน 2 เริ่มหลุม 10 ที่ สนามกอล์ฟ กฟภ. ถ้ามาไม่ได้ แจ้งผู้ดูแลชมรม",
      subject: "พรุ่งนี้มีกิจกรรม: ออกรอบประจำเดือน",
    });
    expect(eventReminderText({ eventDate: "2026-11-29", name: "ประชุมชมรม" }).body).toBe("วันอาทิตย์ที่ 29 พ.ย. 2569 ถ้ามาไม่ได้ แจ้งผู้ดูแลชมรม");
  });

  it("gives the bypass inbox two unread rows", () => {
    const rows = sampleMemberNotifications("2026-11-26");
    expect(rows.map((row) => row.subject)).toEqual(["พรุ่งนี้มีกิจกรรม: ออกรอบประจำเดือน", "เปลี่ยนผู้สอน: กอล์ฟพื้นฐาน"]);
    expect(rows.every((row) => row.read_at === null)).toBe(true);
  });
});
