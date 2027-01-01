import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * Make-up classes a learner books with the credit left: staff switch it on for the project; an
 * instructor opens a make-up class from /coach; a learner cancels a class in time, gets the credit
 * back, and later spends it on that make-up class. The credit is counted once; an empty class can be
 * taken back by the instructor, a booked one cannot. Local database only.
 */

const TITLE = "E2E โครงการคาบสำรอง";
type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let cohortId: string;
let groupId: string;
let pro: Login;
let learner: Login;
let bookingId: string;
const day = new Date(Date.now() + 7 * 3600_000 + 6 * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);
const one = async <T>(sql: string, params: unknown[] = []) => (await query<{ v: T }>(sql, params))[0]?.v;
const credit = () => one<number>("select 3 - hh69.seats_used($1) as v", [bookingId]);
const balance = () => one<number>("select coalesce(sum(delta_sessions), 0)::int as v from public.lesson_entitlement_events where applicant_booking_id = $1", [bookingId]);
const opened = () =>
  query<{ capacity: number; kind: string; status: string; taken: number }>(
    "select s.kind, s.status, s.capacity, (select count(*)::int from hh69.seats st where st.session_id = s.id and st.status <> 'cancelled') as taken from hh69.sessions s where s.cohort_id = $1 and s.opened_by_coach order by s.starts_at",
    [cohortId],
  );

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function confirm(page: Page, button: ReturnType<Page["locator"]>, label: string) {
  await button.click();
  const dialog = page.locator("dialog[open]");
  const said = await dialog.innerText();
  await dialog.getByRole("button", { exact: true, name: label }).click();
  return said;
}

async function shot(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/${name}.png` });
}

async function openClass(page: Page, date: string, start: string, end: string, seats: string) {
  await page.goto("/coach#open");
  const section = page.locator("[data-coach-open]");
  // The fold is open while nothing is listed yet.
  if ((await section.locator("details").getAttribute("open")) === null) await section.getByText("เปิดรอบใหม่").click();
  await section.getByLabel("เปิดเป็น").selectOption({ label: `คาบสำรอง ${TITLE} (ผู้เรียนใช้สิทธิ์ที่เหลือ)` });
  await pickDate(section, "วันที่", date);
  await pickTime(section, "เริ่ม", start);
  await pickTime(section, "เลิก", end);
  await section.getByLabel("ที่นั่ง").fill(seats);
  await section.getByLabel("สถานที่").selectOption({ label: "สนามไดรฟ์ทดสอบ" });
  await section.getByLabel("ช่อง", { exact: true }).fill("5");
  await section.getByRole("button", { name: "เปิดรอบสอน" }).click();
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    // As on the live site: club courses closed to members. A project's learners are not affected.
    await db.query("insert into public.club_modules (club_id, module_key, enabled) values ($1, 'lessons', false)", [clubId]);
  });
  await query(
    "insert into public.members (club_id, user_id, full_name, phone, status) select $1, id, 'ผู้ดูแลทดสอบ E2E', '0812345678', 'active' from auth.users where email = $2",
    [clubId, admin.email],
  );
  // Instructors may open their own times (the club switch, tried in coach-open-slots).
  await query("insert into public.lesson_booking_settings (club_id, coach_self_open, coach_open_max_seats) values ($1, true, 6)", [clubId]);
  await query("insert into public.lesson_venues (club_id, name, bay_count) values ($1, 'สนามไดรฟ์ทดสอบ', 6)", [clubId]);

  pro = await createLogin("mk-pro");
  await query("insert into public.profiles (id, display_name, phone) values ($1, 'โปร คาบสำรอง', '0812345670') on conflict (id) do nothing", [pro.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, pro.id]);
  await query("insert into public.lesson_coaches (club_id, full_name, nickname, user_id) values ($1, 'โปร คาบสำรอง', 'โปรสำรอง', $2)", [clubId, pro.id]);

  learner = await createLogin("mk-learner");
  await query(
    `insert into public.members (club_id, user_id, full_name, first_name, last_name, phone, employee_code, email, status, applicant_type)
     values ($1, $2, 'ผู้เรียนสำรอง ทดสอบ', 'ผู้เรียนสำรอง', 'ทดสอบ', '0811140001', '773001', $3, 'active', 'staff')`,
    [clubId, learner.id, learner.email],
  );
  await query("insert into public.profiles (id, display_name, phone) values ($1, 'ผู้เรียนสำรอง ทดสอบ', '0811140001') on conflict (id) do nothing", [learner.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, learner.id]);

  cohortId = (await one<string>(
    "insert into hh69.cohorts (club_id, title, slug, session_count, is_published, is_test, mode, require_nickname, require_member_no, require_line_id, self_cancel_enabled) values ($1, $2, 'e2e-makeup', 3, true, false, 'open', false, false, false, true) returning id as v",
    [clubId, TITLE],
  )) as string;
  groupId = (await one<string>(
    `with at as (select ((now() at time zone 'Asia/Bangkok')::date + 3 + time '17:00') at time zone 'Asia/Bangkok' as t)
     , r as (insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, weekdays)
             select $1, t, t + interval '1 hour', 'โปรทดสอบ', 'สนามทดสอบ', 4, array[extract(dow from t at time zone 'Asia/Bangkok')::smallint] from at returning id, starts_at, ends_at)
     , s as (insert into hh69.sessions (cohort_id, round_id, kind, session_index, starts_at, ends_at, capacity)
             select $1, r.id, 'regular', n, r.starts_at + (n - 1) * interval '7 days', r.ends_at + (n - 1) * interval '7 days', 4 from r, generate_series(1, 3) n)
     select id as v from r`,
    [cohortId],
  )) as string;
  bookingId = (await one<string>("select booking_id as v from hh69.book_rounds($1, array[$2]::uuid[], $3::jsonb, 1)", [
    cohortId,
    groupId,
    JSON.stringify({ emp_id: "773001", first_name: "ผู้เรียนสำรอง", last_name: "ทดสอบ", phone: "0811140001" }),
  ])) as string;
  // All three classes of the group are theirs: nothing left to spend yet.
  expect(await credit()).toBe(0);
});

test.afterAll(async () => {
  await withDb(cleanup);
});

test("staff switch on make-up self-booking for the project; instructors see the project only then", async ({ page }) => {
  await signIn(page, pro);
  await page.goto("/coach#open");
  await expect(page.locator("[data-coach-open]")).toBeVisible();
  await expect(page.locator("[data-coach-open]").getByLabel("เปิดเป็น")).toHaveCount(0);

  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=settings`);
  const rules = page.locator("#learner-rules");
  await rules.getByText("กติกาสำหรับผู้เรียน", { exact: true }).click();
  const box = rules.getByRole("checkbox", { name: /^ลงคาบสำรองเอง/ });
  await expect(box).not.toBeChecked();
  await box.check();
  await Promise.all([page.waitForURL(/status=cohort-saved/), page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click()]);
  await expect(page.getByText("บันทึกการตั้งค่าแล้ว")).toBeVisible();
  expect(await query("select makeup_self_book_enabled, self_cancel_enabled, self_move_enabled from hh69.cohorts where id = $1", [cohortId])).toEqual([
    { makeup_self_book_enabled: true, self_cancel_enabled: true, self_move_enabled: false },
  ]);
});

test("an instructor opens a make-up class of the project on a phone", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await openClass(page, day, "10:00", "11:00", "2");
  await expect(page.getByText(/เปิดคาบสำรองแล้ว/)).toBeVisible();
  const row = page.locator("[data-coach-opened-class]");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`คาบสำรอง ${TITLE} · สนามไดรฟ์ทดสอบ · ช่อง 5 · ลงแล้ว 0/2`);
  expect(await opened()).toEqual([{ capacity: 2, kind: "makeup", status: "scheduled", taken: 0 }]);
  expect(await one<number>("select count(*)::int as v from public.member_notifications n join public.members m on m.id = n.member_id join auth.users u on u.id = m.user_id where u.email = $1 and n.subject like 'ผู้สอนเปิดคาบสำรอง%'", [admin.email])).toBe(1);
  await shot(page, "coach-makeup-375");

  // The same hour again clashes with it.
  await openClass(page, day, "10:30", "11:30", "1");
  await expect(page.getByText("เวลานี้คุณมีคาบโครงการอยู่แล้ว เลือกเวลาอื่น")).toBeVisible();
  expect((await opened()).length).toBe(1);
});

test("a learner cancels a class, and later spends the credit on the make-up class", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, learner);
  await page.goto("/member/classes/move");
  await expect(page.getByText(/คาบสำรองที่ยังว่าง ลงเองได้ทุกกลุ่ม/)).toBeVisible();
  // No credit left: nothing to spend yet.
  await expect(page.getByRole("link", { name: "ใช้สิทธิ์ที่เหลือ" })).toHaveCount(0);

  // Cancel the last class now, decide later.
  const said = await confirm(page, page.getByRole("button", { name: /^ยกเลิกคาบ/ }).last(), "ยกเลิกคาบนี้");
  expect(said).toContain("ได้สิทธิ์คืน 1 ครั้ง");
  await expect(page.getByText("ยกเลิกคาบแล้ว")).toBeVisible();
  expect([await credit(), await balance()]).toEqual([1, 1]);

  await page.getByRole("link", { name: "ใช้สิทธิ์ที่เหลือ" }).click();
  const makeup = page.locator("button", { hasText: "10:00" }).filter({ hasText: "ว่าง 2 ที่" });
  await expect(makeup).toHaveCount(1);
  await expect(makeup).toContainText("คาบสำรอง");
  await shot(page, "learner-makeup-375");
  expect(await confirm(page, makeup, "จองคาบนี้")).toContain("ใช้สิทธิ์ 1 ครั้ง");
  await expect(page.getByText("จองคาบเรียนแล้ว")).toBeVisible();
  // Counted once: the credit is spent, the history adds up, the class has one learner.
  expect([await credit(), await balance()]).toEqual([0, 0]);
  expect(await opened()).toEqual([{ capacity: 2, kind: "makeup", status: "scheduled", taken: 1 }]);
  expect(await one<number>("select count(*)::int as v from hh69.seats where booking_id = $1 and status <> 'cancelled'", [bookingId])).toBe(3);

  // The instructor sees the learner and can no longer take the class back.
  await signIn(page, pro);
  await page.goto("/coach#open");
  const row = page.locator("[data-coach-opened-class]");
  await expect(row).toContainText("ลงแล้ว 1/2");
  await expect(row).toContainText("มีผู้เรียนลงแล้ว");
  await expect(row.getByRole("button", { name: /^ลบคาบ/ })).toHaveCount(0);
});

test("an instructor takes back an empty make-up class", async ({ page }) => {
  await signIn(page, pro);
  await openClass(page, day, "14:00", "15:00", "1");
  await expect(page.getByText(/เปิดคาบสำรองแล้ว/)).toBeVisible();
  const empty = page.locator("[data-coach-opened-class]").filter({ hasText: "ลงแล้ว 0/1" });
  await confirm(page, empty.getByRole("button", { name: /^ลบคาบ/ }), "ลบ");
  await expect(page.getByText("ลบคาบสำรองที่เปิดไว้แล้ว")).toBeVisible();
  await expect(page.locator("[data-coach-opened-class]")).toHaveCount(1);
  expect((await opened()).map((row) => row.status)).toEqual(["scheduled", "cancelled"]);
  expect(await one<number>("select count(*)::int as v from public.audit_logs where club_id = $1 and action like 'project_class.%_by_coach'", [clubId])).toBe(3);
});
