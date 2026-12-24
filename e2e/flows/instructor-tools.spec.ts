import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, seedPairs, withDb } from "../support/local-db";
import { pickDate } from "../support/pickers";

/**
 * Instructor tools: a learner ticks themselves in by scanning the class's QR, an instructor marks
 * days they cannot teach (staff see the clash first thing and put someone else on the class), and
 * the hourly rate turns the month's teaching into pay. Local database only.
 */

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let coachId: string;
let proMemberId: string;
let standInId: string;
let ids: Awaited<ReturnType<typeof seedPairs>>;
let learner: Login;
let stranger: Login;
let pro: Login;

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

async function shot(page: Page, name: string, fullPage = false) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage, path: `${process.env.E2E_SHOTS}/${name}.png` });
}

/** The nth class of group A, with its Bangkok day and month. */
const lesson = async (index: number) =>
  (
    await query<{ coach_id: string | null; day: string; id: string; month: string }>(
      `select id, coach_id, to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day, to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM') as month
         from hh69.sessions where round_id = $1 and session_index = $2`,
      [ids.groupA, index],
    )
  )[0];
const seat = async (sessionId: string, bookingId: string) =>
  (await query<{ status: string }>("select status from hh69.seats where session_id = $1 and booking_id = $2 and status <> 'cancelled'", [sessionId, bookingId]))[0]?.status;

async function member(login: Login, name: string, nickname: string) {
  await query("insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do nothing", [login.id, name]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, login.id]);
  return (
    await query<{ id: string }>(
      `insert into public.members (club_id, user_id, full_name, nickname, email, status, member_type_id)
       values ($1, $2, $3, $4, $5, 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
      [clubId, login.id, name, nickname, login.email],
    )
  )[0].id;
}
async function instructor(login: Login, name: string, nickname: string) {
  const id = await member(login, name, nickname);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, login.id]);
  const coach = (
    await query<{ id: string }>("insert into public.lesson_coaches (club_id, full_name, nickname, user_id, member_id) values ($1, $2, $3, $4, $5) returning id", [clubId, name, nickname, login.id, id])
  )[0].id;
  return { coach, member: id };
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
  });
  pro = await createLogin("tools-pro");
  learner = await createLogin("tools-learner");
  stranger = await createLogin("tools-stranger");
  const main = await instructor(pro, "โปร ประจำกลุ่ม", "โปรหลัก");
  coachId = main.coach;
  proMemberId = main.member;
  standInId = (await instructor(await createLogin("tools-other"), "โปร สอนแทน", "โปรแทน")).coach;
  const learnerId = await member(learner, "เอหนึ่ง ทดสอบ", "หนึ่ง");
  await member(stranger, "คนนอก ทดสอบ", "นอก");
  ids = await withDb((db) => seedPairs(db, clubId, coachId));
  await query("insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method) values ($1, $2, $3, 'linked', 'manual')", [clubId, ids.a1, learnerId]);
});

test("the instructor shows the class's QR; a linked learner scans it and is ticked in, others are told what to do", async ({ browser, page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions`);
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);

  // Group A's first class started 10 minutes ago: check-in is open.
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  const first = await lesson(1);
  await page.goto(`/coach?date=${first.day}&class=${first.id}`);
  const panel = page.getByRole("dialog", { name: /^ผู้เรียนในคาบ/ });
  await panel.getByRole("button", { name: "แสดง QR ให้ผู้เรียนสแกน" }).click();
  const qr = page.locator("dialog[open]").last();
  await expect(qr.getByRole("img", { name: /^QR เช็กชื่อ/ })).toBeVisible();
  await expect(qr).toContainText("มาสาย");
  await shot(page, "class-qr-375");
  const [{ token }] = await query<{ token: string }>("select token from hh69.class_checkin_tokens where session_id = $1", [first.id]);

  const phone = await browser.newPage({ viewport: { height: 812, width: 375 } });
  await signIn(phone, learner);
  await phone.goto(`/member/check-in?class=${token}`);
  await expect(phone.getByRole("heading", { name: "เช็กชื่อสำเร็จ" })).toBeVisible();
  await shot(phone, "class-checkin-done-375");
  expect(await seat(first.id, ids.a1)).toBe("attended");
  await phone.goto(`/member/check-in?class=${token}`);
  await expect(phone.getByRole("heading", { name: "เช็กชื่อไว้แล้ว" })).toBeVisible();

  // 20 minutes after the start it counts as late.
  await query("update hh69.seats set status = 'booked', checked_in_at = null where session_id = $1 and booking_id = $2", [first.id, ids.a1]);
  await query("update hh69.sessions set starts_at = now() - interval '20 minutes' where id = $1", [first.id]);
  await phone.goto(`/member/check-in?class=${token}`);
  await expect(phone.getByRole("heading", { name: "เช็กชื่อแล้ว (มาสาย)" })).toBeVisible();
  expect(await seat(first.id, ids.a1)).toBe("late");

  // A member with no application here, and a QR that is not one.
  await signIn(phone, stranger);
  await phone.goto(`/member/check-in?class=${token}`);
  await expect(phone.getByRole("heading", { name: "ยังไม่พบชื่อคุณในโครงการนี้" })).toBeVisible();
  await expect(phone.getByText("บอกผู้สอนให้เช็กชื่อให้")).toBeVisible();
  await phone.goto("/member/check-in?class=0123456789abcdef0123456789abcdef");
  await expect(phone.getByRole("heading", { name: "QR นี้ใช้เช็กชื่อไม่ได้" })).toBeVisible();
  await phone.close();

  // Staff see the same button in the calendar's class panel.
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto(`/admin/lessons?date=${first.day}&class=${first.id}`);
  await expect(page.getByRole("dialog").getByRole("button", { name: "แสดง QR ให้ผู้เรียนสแกน" })).toBeVisible();
  // Not for a class days away.
  const later = await lesson(3);
  await page.goto(`/admin/lessons?date=${later.day}&class=${later.id}`);
  await expect(page.getByRole("dialog").getByRole("button", { name: "แสดง QR ให้ผู้เรียนสแกน" })).toHaveCount(0);
});

test("an instructor marks a day away; staff are told, see it on the class and cannot put them back on it", async ({ page }) => {
  const third = await lesson(3);
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await page.goto("/coach");
  const away = page.locator("#away");
  await away.getByText("แจ้งวันที่ไม่ว่าง", { exact: true }).click();
  await pickDate(away, "ตั้งแต่วันที่", third.day);
  await away.locator('input[name="reason"]').fill("ไปแข่งต่างจังหวัด");
  await shot(page, "away-form-375");
  await away.getByRole("button", { name: "บันทึกวันที่ไม่ว่าง" }).click();
  await expect(page.getByText("วันนั้นคุณมีคาบสอนอยู่").first()).toBeVisible();
  await expect(away).toContainText("ไปแข่งต่างจังหวัด");
  await expect(away).toContainText("วันที่ไม่ว่างมีคาบสอนอยู่ 1 คาบ");
  await away.scrollIntoViewIfNeeded();
  await shot(page, "away-list-375");
  expect(await query("select starts_on::text, ends_on::text from public.lesson_coach_away where coach_id = $1", [coachId])).toEqual([{ ends_on: third.day, starts_on: third.day }]);

  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto("/admin");
  await page.getByRole("link", { name: /ผู้สอนไม่ว่างแต่มีคาบ 1 คาบ/ }).click();
  await expect(page).toHaveURL(new RegExp(`class=${third.id}`));
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("ผู้สอนแจ้งว่าไม่ว่างวันนี้");
  await expect(panel).toContainText("ไปแข่งต่างจังหวัด");
  await shot(page, "away-class-panel-1280");
  await panel.locator('select[name="coachId"]').selectOption(standInId);
  await panel.getByRole("button", { exact: true, name: "เปลี่ยน" }).click();
  await expect.poll(async () => (await lesson(3)).coach_id).toBe(standInId);
  // The away instructor is listed but cannot be picked for that day.
  await page.goto(`/admin/lessons?date=${third.day}&class=${third.id}`);
  await panel.getByText("เปลี่ยนผู้สอนเฉพาะคาบนี้").click();
  await expect(panel.locator(`option[value="${coachId}"]`)).toBeDisabled();
  await expect(panel.locator(`option[value="${coachId}"]`)).toContainText("ไม่ว่างวันนี้");
  await page.goto("/admin");
  await expect(page.getByText("ผู้สอนไม่ว่างแต่มีคาบ")).toHaveCount(0);

  // Staff note days for another instructor from their schedule.
  await page.goto(`/coach?coach=${standInId}`);
  const theirs = page.locator("#away");
  await theirs.getByText("แจ้งวันที่ไม่ว่าง", { exact: true }).click();
  await pickDate(theirs, "ตั้งแต่วันที่", third.day);
  await theirs.getByRole("button", { name: "บันทึกวันที่ไม่ว่าง" }).click();
  await expect(page.getByText("บันทึกแล้ว แต่วันนั้นคุณมีคาบสอนอยู่").first()).toBeVisible();
  expect((await query("select 1 from public.lesson_coach_away where coach_id = $1", [standInId])).length).toBe(1);
  await query("delete from public.lesson_coach_away where coach_id = $1", [standInId]);

  // The instructor takes the day back.
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await page.goto("/coach#away");
  await away.getByRole("button", { name: /^ลบวันที่ไม่ว่าง/ }).click();
  await page.getByRole("button", { exact: true, name: "ลบ" }).last().click();
  await expect(page.getByText("ลบวันที่ไม่ว่างแล้ว").first()).toBeVisible();
  expect(await query("select 1 from public.lesson_coach_away where coach_id = $1", [coachId])).toEqual([]);
});

test("staff set an hourly rate; the month's pay shows for staff with a CSV, and for the instructor", async ({ page }) => {
  // One class already taught: an hour that ended an hour ago.
  const first = await lesson(1);
  await query("update hh69.sessions set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = $1", [first.id]);
  const { month } = await lesson(1);

  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, admin);
  await page.goto(`/admin/members?member=${proMemberId}`);
  const pay = page.locator("section", { has: page.locator("#instructor-pay-title") });
  await pay.locator('input[name="rate"]').fill("500");
  await pay.getByRole("button", { name: "บันทึกค่าสอน" }).click();
  await expect(page.getByText("บันทึกค่าสอนต่อชั่วโมงแล้ว").first()).toBeVisible();
  await shot(page, "rate-375");
  expect(await query("select hourly_rate::text from public.lesson_coach_pay where coach_id = $1", [coachId])).toEqual([{ hourly_rate: "500.00" }]);

  await page.goto(`/admin/reports/pay?month=${month}`);
  const row = page.locator("li").filter({ hasText: "โปร ประจำกลุ่ม (โปรหลัก)" });
  await expect(row).toContainText("1 คาบ");
  await expect(row).toContainText("500 บาท");
  await shot(page, "pay-375", true);
  const csv = await page.request.get(`/admin/reports/pay/export?month=${month}`);
  expect(csv.ok()).toBe(true);
  const text = await csv.text();
  expect(text).toContain("โปร ประจำกลุ่ม (โปรหลัก)");
  expect(text).toContain("รวม,,1,1,,500");

  await signIn(page, pro);
  await page.goto("/coach#hours");
  await expect(page.locator("#hours")).toContainText("500 บาท");
});
