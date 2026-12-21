import { describe, expect, it } from "vitest";

import { hh69AdminStatusText, hh69AdminStatusTone } from "./admin";
import { groupChangePeople, groupMovedNotice, groupmatesNotice } from "./group-change";

const round = { coach: "โปรเอ", ends_at: "2026-12-28T11:00:00Z", location: "สนามไดรฟ์", starts_at: "2026-12-28T10:00:00Z", weekdays: [1] };

describe("group change notices", () => {
  it("tells the learner who moved the new day, time, place, coach and next class", () => {
    const { body, subject } = groupMovedNotice("half-half-69", round, "2027-01-04T10:00:00Z");
    expect(subject).toBe("เปลี่ยนกลุ่มเรียน: half-half-69");
    expect(body).toBe(
      "คุณย้ายมาเรียนทุกวันจันทร์ 17:00–18:00 น. ที่ สนามไดรฟ์ ผู้สอน โปรเอ ครั้งถัดไป 4 ม.ค. 70 คาบที่เรียนไปแล้วยังอยู่ครบ ถ้าไม่สะดวก ติดต่อเจ้าหน้าที่ชมรม",
    );
  });

  it("leaves out what is not known", () => {
    const { body } = groupMovedNotice("x", { ...round, coach: "", location: " " }, null);
    expect(body).toBe("คุณย้ายมาเรียนทุกวันจันทร์ 17:00–18:00 น. คาบที่เรียนไปแล้วยังอยู่ครบ ถ้าไม่สะดวก ติดต่อเจ้าหน้าที่ชมรม");
  });

  it("tells those who stay that their own times are the same", () => {
    expect(groupmatesNotice("x").body).toContain("เหมือนเดิม");
  });

  it("tells one person once, about their own move first", () => {
    const people = groupChangePeople([
      { bookingId: "a", memberId: "m1", moved: false },
      { bookingId: "b", memberId: "m1", moved: true },
      { bookingId: "c", memberId: null, moved: false },
      { bookingId: "d", memberId: null, moved: false },
    ]);
    expect(people.map((person) => person.bookingId)).toEqual(["b", "c", "d"]);
  });
});

describe("banner after a move", () => {
  it("says who was told and who staff must tell", () => {
    expect(hh69AdminStatusText("booking-swapped:4/4")).toContain("แจ้งเตือนในแอปแล้วทั้ง 4 คน");
    expect(hh69AdminStatusText("booking-swapped:1/4")).toContain("1 จาก 4 คนที่เกี่ยวข้อง อีก 3 คนยังไม่ได้จับคู่");
    expect(hh69AdminStatusText("booking-moved:0/2")).toContain("คนที่เกี่ยวข้อง 2 คนยังไม่ได้จับคู่");
    expect(hh69AdminStatusText("booking-moved:1/0")).not.toContain("แจ้งเตือน");
    expect(hh69AdminStatusText("booking-moved:<b>")).toBeNull();
    expect(hh69AdminStatusText("booking-moved")).toContain("ย้ายกลุ่มแล้ว");
  });

  it("is green when everyone was told, amber (stays on screen) while staff have people to tell", () => {
    expect(hh69AdminStatusTone("booking-swapped")).toBe("success");
    expect(hh69AdminStatusTone("booking-swapped:4/4")).toBe("success");
    expect(hh69AdminStatusTone("booking-swapped:1/4")).toBe("warning");
    expect(hh69AdminStatusTone("booking-swapped-untold")).toBe("warning");
    expect(hh69AdminStatusText("booking-swapped-untold")).toContain("ส่งแจ้งเตือนไม่สำเร็จ");
  });
});
