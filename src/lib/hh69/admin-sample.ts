/**
 * Sample data for the admin bypass preview (`?bypass=admin` with AUTH_BYPASS_ENABLED=true), so
 * /admin/enroll can be checked without the database. Every name and number is made up.
 */

import type { Hh69Booking, Hh69Cohort, Hh69Round, Hh69Settings } from "./types";

export const HH69_SAMPLE_COHORT_ID = "6a1f0c2e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const HH69_SAMPLE_OLD_COHORT_ID = "5b2e1d3c-4a5b-4c6d-9e8f-1a2b3c4d5e6f";

const sampleTerms = `# ข้อกำหนดการสมัครเรียนกอล์ฟ
1. สมัครได้เฉพาะพนักงาน กฟภ. ที่เป็นสมาชิกสมาคมสโมสร
2. คอร์สละ 10 ครั้ง เรียนสัปดาห์ละครั้งตามวันและเวลาของกลุ่มที่เลือก สมัครได้คนละ 1 กลุ่ม ใครยืนยันก่อนได้ก่อน
3. ยกเลิกได้โดยแจ้งเลขานุการชมรม **ก่อนวันเรียนอย่างน้อย 2 วัน**

## ข้อมูลส่วนบุคคล
ชมรมใช้ชื่อ รหัสพนักงาน และเบอร์โทรศัพท์ เพื่อจัดรอบเรียนและติดต่อเท่านั้น และลบหลังจบโครงการ`;

export const hh69SampleSettings: Hh69Settings = {
  contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ โทร 02-590-5555",
  page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
};

export const hh69SampleCohorts: Hh69Cohort[] = [
  {
    club_id: null,
    slug: "half-half-69",
    close_at: "2026-12-20T17:00:00+07:00",
    created_at: "2026-11-25T10:00:00+07:00",
    id: HH69_SAMPLE_COHORT_ID,
    is_published: true,
    is_test: false,
    max_per_person: 1,
    member_lookup_label: "ค้นหาหมายเลขสมาชิก",
    member_lookup_url: "https://peagc.vercel.app/member",
    mode: "auto",
    must_scroll: true,
    open_at: "2026-12-01T09:00:00+07:00",
    require_line_id: false,
    require_member_no: true,
    require_nickname: true,
    require_roster: false,
    session_count: 10,
    skip_dates: ["2026-12-31", "2027-01-01"],
    terms_md: sampleTerms,
    terms_version: 2,
    title: "โครงการกอล์ฟคนละครึ่ง ธันวาคม 2569",
    page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
    contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ โทร 02-590-5555",
    updated_at: "2026-11-28T15:30:00+07:00",
  },
  {
    club_id: null,
    slug: "trial-oct-2569",
    close_at: "2026-10-31T17:00:00+07:00",
    created_at: "2026-10-01T10:00:00+07:00",
    id: HH69_SAMPLE_OLD_COHORT_ID,
    is_published: false,
    is_test: true,
    max_per_person: 1,
    member_lookup_label: "ค้นหาหมายเลขสมาชิก",
    member_lookup_url: null,
    mode: "closed",
    must_scroll: true,
    open_at: "2026-10-15T09:00:00+07:00",
    require_line_id: false,
    require_member_no: true,
    require_nickname: true,
    require_roster: true,
    session_count: 8,
    skip_dates: [],
    terms_md: sampleTerms,
    terms_version: 1,
    title: "โครงการทดลอง ตุลาคม 2569",
    page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
    contact_text: "",
    updated_at: "2026-11-02T09:00:00+07:00",
  },
];

/**
 * Class groups: the first session of each (Sat, Sun, Mon + Thu twice a week, and Thu; the Thursday
 * ones meet the 31 Dec holiday).
 */
const roundSpecs: Array<{ capacity: number; coach: string; day: string; end: string; id: string; isOpen?: boolean; start: string; weekdays?: number[] }> = [
  { capacity: 5, coach: "โปรสมชาย", day: "2026-12-12", end: "10:00", id: "a1000000-0000-4000-8000-000000000001", start: "08:00" },
  { capacity: 6, coach: "โปรสมชาย", day: "2026-12-12", end: "12:00", id: "a1000000-0000-4000-8000-000000000002", start: "10:00" },
  { capacity: 8, coach: "โปรวิภา", day: "2026-12-13", end: "10:00", id: "a1000000-0000-4000-8000-000000000003", start: "08:00" },
  { capacity: 8, coach: "โปรวิภา", day: "2026-12-13", end: "12:00", id: "a1000000-0000-4000-8000-000000000004", start: "10:00" },
  { capacity: 6, coach: "โปรสมชาย", day: "2026-12-14", end: "19:00", id: "a1000000-0000-4000-8000-000000000005", start: "17:00", weekdays: [1, 4] },
  { capacity: 6, coach: "โปรวิภา", day: "2026-12-17", end: "19:00", id: "a1000000-0000-4000-8000-000000000006", isOpen: false, start: "17:00" },
];

const people: Array<[string, string, string]> = [
  ["สมชาย", "ใจงาม", "ชาย"],
  ["วรรณา", "ศรีสุข", "วรรณ"],
  ["ประเสริฐ", "ทองดี", "เสริฐ"],
  ["กมลชนก", "แสงทอง", "กมล"],
  ["ธนากร", "บุญมา", "ธน"],
  ["สุภาพร", "รัตนวงศ์", "ภา"],
  ["อนุชา", "พรหมมา", "นุ"],
  ["จิราพร", "มีสุข", "จิ"],
  ["วีระพงษ์", "ชัยมงคล", "วี"],
  ["ณัฐธิดา", "สายบุญ", "ณัฐ"],
  ["ปิยะ", "เกษมสุข", "ปิ"],
  ["ศิริพร", "อินทร์แก้ว", "ศิ"],
  ["เกียรติศักดิ์", "ดวงดี", "เกียรติ"],
  ["อรอุมา", "ทองคำ", "อร"],
  ["พงศกร", "นาคสวัสดิ์", "พงศ์"],
  ["มาลัย", "ศรีวงศ์", "มาลัย"],
];

/** Which rounds each sample person booked, in booking order (index into roundSpecs). */
const picks: number[][] = [[0, 2], [0], [2, 3], [0, 1], [1], [0, 4], [3], [0], [2], [1, 3], [0], [4], [2, 5], [1], [3, 4], [5]];

function buildSample() {
  const bookings: Hh69Booking[] = [];
  const openedAt = Date.parse("2026-12-01T09:00:00+07:00");
  let ms = openedAt + 1_240;
  people.forEach(([first, last, nick], personIndex) => {
    const ref = `GC-${String(personIndex + 101).padStart(6, "0")}`;
    const createdAt = new Date(ms).toISOString();
    picks[personIndex].forEach((roundIndex, pickIndex) => {
      const cancelled = personIndex === 7;
      bookings.push({
        anonymized_at: null,
        cancel_reason: cancelled ? "ติดประชุม ขอสละสิทธิ์" : null,
        cancelled_at: cancelled ? "2026-12-02T08:15:00+07:00" : null,
        cancelled_by: null,
        cohort_id: HH69_SAMPLE_COHORT_ID,
        consented_at: new Date(ms - 4_000).toISOString(),
        created_at: createdAt,
        emp_id: String(500100 + personIndex * 37),
        first_name: first,
        id: `b1000000-0000-4000-8000-${String(personIndex * 10 + pickIndex).padStart(12, "0")}`,
        last_name: last,
        line_id: personIndex % 3 === 0 ? `golf${personIndex}` : null,
        member_no: `A${String(2040 + personIndex * 3).padStart(5, "0")}`,
        nickname: nick,
        phone: `08${String(10000000 + personIndex * 1234567).slice(0, 8)}`,
        ref,
        round_id: roundSpecs[roundIndex].id,
        terms_version: 2,
      });
    });
    ms += 650 + personIndex * 310;
  });

  const rounds: Hh69Round[] = roundSpecs.map((spec) => ({
    booked: bookings.filter((row) => row.round_id === spec.id && !row.cancelled_at).length,
    capacity: spec.capacity,
    coach: spec.coach,
    cohort_id: HH69_SAMPLE_COHORT_ID,
    ends_at: `${spec.day}T${spec.end}:00+07:00`,
    id: spec.id,
    is_open: spec.isOpen ?? true,
    location: "สนามไดรฟ์ชมรมกอล์ฟ กฟภ. (งามวงศ์วาน)",
    starts_at: `${spec.day}T${spec.start}:00+07:00`,
    weekdays: spec.weekdays ?? [],
  }));

  return { bookings, rounds };
}

/** Rounds and bookings of a sample cohort (the older sample cohort has none). */
export function hh69AdminSample(cohortId: string | null) {
  if (cohortId && cohortId !== HH69_SAMPLE_COHORT_ID) return { bookings: [] as Hh69Booking[], rounds: [] as Hh69Round[] };
  return buildSample();
}
