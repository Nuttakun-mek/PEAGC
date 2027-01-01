import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * Instructors open their own teaching times: hidden until staff switch it on; an instructor opens
 * a round on a phone; a clash is refused; a member books the round as usual; a booked round can no
 * longer be taken back by the instructor, an empty one can. Local database only.
 */

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let coachId: string;
let pro: Login;
let learner: Login;
const day = new Date(Date.now() + 7 * 3600_000 + 3 * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function shot(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/${name}.png` });
}

async function member(login: Login, name: string) {
  await query("insert into public.profiles (id, display_name, phone) values ($1, $2, '0812345678') on conflict (id) do nothing", [login.id, name]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, login.id]);
  return (
    await query<{ id: string }>(
      `insert into public.members (club_id, user_id, full_name, email, phone, status, member_type_id)
       values ($1, $2, $3, $4, '0812345678', 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
      [clubId, login.id, name, login.email],
    )
  )[0].id;
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
  });
  // Staff hear about each round on their member record (notifications go to members).
  await query("update public.profiles set phone = '0812345678' where id = (select id from auth.users where email = $1)", [admin.email]);
  await query(
    "insert into public.members (club_id, user_id, full_name, phone, status) select $1, id, 'ผู้ดูแลทดสอบ E2E', '0812345678', 'active' from auth.users where email = $2",
    [clubId, admin.email],
  );
  pro = await createLogin("open-pro");
  learner = await createLogin("open-learner");
  const proMember = await member(pro, "โปร เปิดรอบ");
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, pro.id]);
  coachId = (
    await query<{ id: string }>("insert into public.lesson_coaches (club_id, full_name, nickname, user_id, member_id) values ($1, 'โปร เปิดรอบ', 'โปรเปิด', $2, $3) returning id", [clubId, pro.id, proMember])
  )[0].id;
  await member(learner, "ผู้เรียน จองรอบ");
  await query("insert into public.lesson_programs (club_id, name) values ($1, 'คอร์สพื้นฐานวงสวิง')", [clubId]);
  await query("insert into public.lesson_venues (club_id, name, bay_count) values ($1, 'สนามไดรฟ์ทดสอบ', 6)", [clubId]);
  // Booking is open for members (the club's window), with no other rules in the way.
  await query("insert into public.lesson_booking_settings (club_id, booking_open_at) values ($1, now() - interval '1 day')", [clubId]);
});

test.afterAll(async () => {
  await withDb(cleanup);
});

test("instructors see nothing until staff switch it on", async ({ page }) => {
  await signIn(page, pro);
  await page.goto("/coach");
  await expect(page.getByRole("heading", { name: "วันที่ไม่ว่าง" })).toBeVisible();
  await expect(page.locator("[data-coach-open]")).toHaveCount(0);

  await signIn(page, admin);
  await page.goto("/admin/lessons?tab=settings#coach-open");
  const box = page.locator("[data-coach-open-settings]");
  await box.getByLabel(/ให้ผู้สอนเปิดรอบสอนเองได้/).check();
  await box.getByLabel("ที่นั่งต่อรอบไม่เกิน").fill("4");
  await box.getByRole("button", { name: "บันทึกการตั้งค่าผู้สอน" }).click();
  await expect(page.getByText("บันทึกการตั้งค่าผู้สอนเปิดรอบสอนเองแล้ว")).toBeVisible();
  const [saved] = await query<{ coach_open_max_seats: number; coach_self_open: boolean }>("select coach_self_open, coach_open_max_seats from public.lesson_booking_settings where club_id = $1", [clubId]);
  expect(saved).toEqual({ coach_open_max_seats: 4, coach_self_open: true });
});

test("an instructor opens a round on a phone, and a clash is refused", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await page.goto("/coach#open");
  const section = page.locator("[data-coach-open]");
  await expect(section).toContainText("ยังไม่มีรอบที่คุณเปิดเอง");
  await pickDate(section, "วันที่", day);
  await pickTime(section, "เริ่ม", "09:00");
  await pickTime(section, "เลิก", "10:00");
  await section.getByLabel("ที่นั่ง").fill("2");
  await section.getByLabel("สถานที่").selectOption({ label: "สนามไดรฟ์ทดสอบ" });
  await section.getByLabel("ช่อง", { exact: true }).fill("3");
  await section.getByRole("button", { name: "เปิดรอบสอน" }).click();
  await expect(page.getByText(/เปิดรอบสอนแล้ว สมาชิกจองได้ทันที/)).toBeVisible();
  await expect(page.locator("[data-coach-opened]")).toHaveCount(1);
  await expect(page.locator("[data-coach-opened]")).toContainText("คอร์สพื้นฐานวงสวิง");
  await expect(page.locator("[data-coach-opened]")).toContainText("สนามไดรฟ์ทดสอบ · ช่อง 3 · จองแล้ว 0/2");
  const rows = await query<{ coach_id: string; opened_by_coach: boolean; status: string }>("select coach_id, opened_by_coach, status from public.lesson_slots where club_id = $1", [clubId]);
  expect(rows).toEqual([{ coach_id: coachId, opened_by_coach: true, status: "open" }]);
  await shot(page, "coach-open-375");

  // The same morning again overlaps: refused with a reason.
  await page.goto("/coach#open");
  const again = page.locator("[data-coach-open]");
  await again.getByText("เปิดรอบใหม่").click();
  await pickDate(again, "วันที่", day);
  await pickTime(again, "เริ่ม", "09:30");
  await pickTime(again, "เลิก", "10:30");
  await again.getByRole("button", { name: "เปิดรอบสอน" }).click();
  await expect(page.getByText("เวลานี้คุณมีรอบสอนอยู่แล้ว เลือกเวลาอื่น")).toBeVisible();
  // Too many seats for the club's limit (4).
  await page.goto("/coach#open");
  const big = page.locator("[data-coach-open]");
  await big.getByText("เปิดรอบใหม่").click();
  await pickDate(big, "วันที่", day);
  await pickTime(big, "เริ่ม", "13:00");
  await pickTime(big, "เลิก", "14:00");
  await big.getByLabel("ที่นั่ง").evaluate((input: HTMLInputElement) => input.removeAttribute("max"));
  await big.getByLabel("ที่นั่ง").fill("5");
  await big.getByRole("button", { name: "เปิดรอบสอน" }).click();
  await expect(page.getByText("จำนวนที่นั่งเกินที่ชมรมกำหนด")).toBeVisible();
  expect((await query("select id from public.lesson_slots where club_id = $1", [clubId])).length).toBe(1);
});

test("a member books it as usual; then the instructor can no longer take it back", async ({ page }) => {
  const [{ id: slotId }] = await query<{ id: string }>("select id from public.lesson_slots where club_id = $1", [clubId]);
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, learner);
  await page.goto("/member/lessons");
  const slot = page.locator(`#slot-${slotId}`);
  await expect(slot).toContainText("โปรเปิด");
  await slot.getByRole("button", { name: "จองรอบนี้" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "จองรอบนี้" }).click();
  await expect.poll(async () => (await query<{ status: string }>("select status from public.lesson_bookings where slot_id = $1", [slotId]))[0]?.status).toBe("booked");

  await signIn(page, pro);
  await page.goto("/coach#open");
  const row = page.locator(`[data-coach-opened="${slotId}"]`);
  await expect(row).toContainText("จองแล้ว 1/2");
  await expect(row).toContainText("มีคนจองแล้ว");
  await expect(row.getByRole("button", { name: /^ลบรอบ/ })).toHaveCount(0);
});

test("an empty round can be taken back, and staff were told about each round", async ({ page }) => {
  await signIn(page, pro);
  await page.goto("/coach#open");
  const section = page.locator("[data-coach-open]");
  await section.getByText("เปิดรอบใหม่").click();
  await pickDate(section, "วันที่", day);
  await pickTime(section, "เริ่ม", "15:00");
  await pickTime(section, "เลิก", "16:30");
  await section.getByRole("button", { name: "เปิดรอบสอน" }).click();
  await expect(page.locator("[data-coach-opened]")).toHaveCount(2);
  const empty = page.locator("[data-coach-opened]").filter({ hasText: "จองแล้ว 0/1" });
  await empty.getByRole("button", { name: /^ลบรอบ/ }).click();
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "ลบ" }).click();
  await expect(page.getByText("ลบรอบที่เปิดไว้แล้ว")).toBeVisible();
  await expect(page.locator("[data-coach-opened]")).toHaveCount(1);

  const notices = await query<{ subject: string }>(
    "select n.subject from public.member_notifications n join public.members m on m.id = n.member_id where n.club_id = $1 and n.metadata ->> 'trigger' = 'lesson.coach_opened'",
    [clubId],
  );
  expect(notices.length).toBe(2);
  expect(notices[0].subject).toContain("โปรเปิด");
});
