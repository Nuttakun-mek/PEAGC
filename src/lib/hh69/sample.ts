import type { Hh69PublicCohort } from "./public";
import { hh69BangkokDate, hh69BangkokWeekday } from "./series";
import type { Hh69Availability, Hh69AvailabilityRound, Hh69Settings } from "./types";

/**
 * Sample data for the public bypass preview (`/enroll/<any name>?bypass=member` with
 * AUTH_BYPASS_ENABLED=true), so the page can be checked without the database. Add
 * `&preview=before` to see the countdown open by itself, `&preview=closed` for the closed page.
 * Every name and number is made up. Admin samples live in admin-sample.ts.
 */

export const HH69_PUBLIC_SAMPLE_COHORT_ID = "3c9d2b7e-5f1a-4d6c-9b2e-7a8f0e1d2c3b";

/** ?preview= of the bypass sample: opens soon, closed, open now, or open now as a test project. */
export type Hh69PreviewVariant = "before" | "closed" | "open" | "test";

export function hh69PreviewVariant(value: string | undefined): Hh69PreviewVariant {
  return value === "before" || value === "closed" || value === "test" ? value : "open";
}

export const hh69PublicSampleSettings: Hh69Settings = {
  contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ โทร 02-590-5555 หรือ LINE @peagc",
  page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
};

const sampleTerms = `# ข้อกำหนดการสมัครเรียนกอล์ฟ
1. สมัครได้เฉพาะพนักงาน กฟภ. ที่เป็นสมาชิกสมาคมสโมสร
2. คอร์สละ 10 ครั้ง เรียนสัปดาห์ละครั้งตามวันและเวลาของกลุ่มที่เลือก สมัครได้คนละ 1 กลุ่ม ใครยืนยันก่อนได้ก่อน
3. มาถึงสนามก่อนเวลาเรียน 15 นาที เตรียมรองเท้าผ้าใบหรือรองเท้ากอล์ฟ
4. ไม่มาเรียนโดยไม่แจ้ง จะไม่ได้สิทธิ์สมัครรุ่นถัดไป
5. ยกเลิกได้โดยแจ้งเลขานุการชมรม **ก่อนวันเรียนอย่างน้อย 2 วัน**

## ข้อมูลส่วนบุคคล
ชมรมใช้ชื่อ รหัสพนักงาน เบอร์โทรศัพท์ และ LINE ID เพื่อจัดรอบเรียนและติดต่อเรื่องการเรียนเท่านั้น
และลบข้อมูลเหล่านี้หลังจบรุ่น

## อุปกรณ์
- ชมรมมีไม้กอล์ฟให้ยืมระหว่างเรียน
- ลูกกอล์ฟสำหรับซ้อมรวมอยู่ในค่าเรียนแล้ว`;

/** "2026-12-10" + "06:30" → Bangkok wall time as an ISO instant. */
function bangkokAt(nowMs: number, dayOffset: number, hhmm: string) {
  const day = new Date(nowMs + 7 * 3_600_000 + dayOffset * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${day}T${hhmm}:00+07:00`).toISOString();
}

export function hh69PublicSampleCohort(variant: Hh69PreviewVariant, nowMs: number): Hh69PublicCohort {
  const minute = 60_000;
  return {
    close_at: new Date(nowMs + 3 * 86_400_000).toISOString(),
    contact_text: hh69PublicSampleSettings.contact_text,
    id: HH69_PUBLIC_SAMPLE_COHORT_ID,
    is_test: variant === "test",
    page_title: hh69PublicSampleSettings.page_title,
    session_count: 10,
    skip_dates: [],
    slug: "sample",
    max_per_person: 1,
    member_lookup_label: "ค้นหาหมายเลขสมาชิก",
    member_lookup_url: "https://peagc.vercel.app/member",
    mode: variant === "closed" ? "closed" : "auto",
    must_scroll: true,
    // "before": opens about 90 seconds after the page loads, on a whole minute.
    open_at: new Date(variant === "before" ? Math.ceil((nowMs + 90_000) / minute) * minute : nowMs - 3_600_000).toISOString(),
    require_line_id: false,
    require_member_no: true,
    require_nickname: true,
    require_roster: false,
    terms_md: sampleTerms,
    terms_version: 3,
    title: "คอร์สกอล์ฟ รุ่นที่ 1 ปี 2570",
  };
}

/** `twice`: the group also meets 3 days after its weekday (e.g. Monday and Thursday). */
type SampleRound = Omit<Hh69AvailabilityRound, "ends_at" | "starts_at" | "weekdays"> & { day: number; end: string; start: string; twice?: boolean };

const sampleRounds: SampleRound[] = [
  { booked: 7, capacity: 8, coach: "โค้ชเอก", day: 7, end: "08:00", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b21", is_open: true, location: "สนามไดรฟ์ กฟภ. งามวงศ์วาน", start: "06:30" },
  { booked: 3, capacity: 8, coach: "โค้ชบี", day: 7, end: "09:30", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b22", is_open: true, location: "สนามไดรฟ์ กฟภ. งามวงศ์วาน", start: "08:00" },
  { booked: 10, capacity: 10, coach: "โค้ชเอก", day: 8, end: "08:00", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b23", is_open: true, location: "สนามไดรฟ์ กฟภ. งามวงศ์วาน", start: "06:30" },
  { booked: 0, capacity: 6, coach: "โค้ชบี", day: 8, end: "09:30", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b24", is_open: false, location: "สนามไดรฟ์ กฟภ. งามวงศ์วาน", start: "08:00" },
  { booked: 5, capacity: 12, coach: "โค้ชซี", day: 10, end: "18:30", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b25", is_open: true, location: "สนามกอล์ฟ กฟภ. ลำลูกกา", start: "17:00" },
  { booked: 11, capacity: 12, coach: "โค้ชซี", day: 10, end: "20:00", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b26", is_open: true, location: "สนามกอล์ฟ กฟภ. ลำลูกกา", start: "18:30" },
  { booked: 4, capacity: 10, coach: "โค้ชเอก", day: 9, end: "19:00", id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b27", is_open: true, location: "สนามไดรฟ์ กฟภ. งามวงศ์วาน", start: "17:30", twice: true },
];

/**
 * Availability for the preview. Each `tick` (one per poll) after opening, another seat is taken
 * somewhere, so the gold flash and "เพิ่งเต็ม" messages can be seen without real traffic.
 */
export function hh69PublicSampleAvailability(cohort: Hh69PublicCohort, nowMs: number, tick = 0): Hh69Availability {
  const openAt = cohort.open_at ? Date.parse(cohort.open_at) : 0;
  const closeAt = cohort.close_at ? Date.parse(cohort.close_at) : Number.POSITIVE_INFINITY;
  const isOpen = cohort.mode === "open" || (cohort.mode === "auto" && nowMs >= openAt && nowMs < closeAt);
  const anchor = Date.parse(cohort.open_at ?? new Date(nowMs).toISOString());

  const rounds = sampleRounds.map(({ day, end, start, twice, ...round }) => {
    const startsAt = bangkokAt(anchor, day, start);
    const weekday = hh69BangkokWeekday(startsAt);
    return { ...round, ends_at: bangkokAt(anchor, day, end), starts_at: startsAt, weekdays: twice ? [weekday, (weekday + 3) % 7] : [weekday] };
  });
  if (isOpen) {
    for (let step = 1; step <= Math.min(Math.floor(tick / 2), 500); step += 1) {
      const round = rounds[step % rounds.length];
      if (round.is_open && round.booked < round.capacity) round.booked += 1;
    }
  }

  return {
    cohort: {
      close_at: cohort.close_at,
      id: cohort.id,
      is_open: isOpen,
      max_per_person: cohort.max_per_person,
      mode: cohort.mode,
      open_at: cohort.open_at,
      // 10 weekly sessions; the third week of the first day's groups is a holiday.
      session_count: 10,
      slug: cohort.slug,
      skip_dates: [hh69BangkokDate(bangkokAt(anchor, 21, "12:00"))],
      terms_version: cohort.terms_version,
      title: cohort.title,
    },
    rounds,
    server_now: new Date(nowMs).toISOString(),
  };
}
