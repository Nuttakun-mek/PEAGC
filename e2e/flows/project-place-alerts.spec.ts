import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * Notices about free places: staff switch them on for a project; a learner cancels a class and
 * another learner of the same run, with credit left, is told in the app, opens the notice and takes
 * the place; an instructor opens a make-up class and every learner who could take it is told; a
 * learner who turned the notices off is not. Local database only.
 */

const TITLE = "E2E โครงการประกาศที่ว่าง";
type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let cohortId: string;
let pro: Login;
const learners: Record<"a" | "b" | "c", { booking: string; login: Login; member: string }> = {} as never;
const day = new Date(Date.now() + 7 * 3600_000 + 8 * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);
const one = async <T>(sql: string, params: unknown[] = []) => (await query<{ v: T }>(sql, params))[0]?.v;
const credit = (who: "a" | "b" | "c") => one<number>("select 4 - hh69.seats_used($1) as v", [learners[who].booking]);
/** The notices about free places a learner has, newest first, as text. */
const notices = (who: "a" | "b" | "c") =>
  query<{ body: string; link: string }>(
    "select body, metadata->>'link' as link from public.member_notifications where member_id = $1 and metadata->>'trigger' = 'hh69.place_open' order by created_at desc, updated_at desc",
    [learners[who].member],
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

async function openClass(page: Page, start: string, end: string, seats: string) {
  await page.goto("/coach#open");
  const section = page.locator("[data-coach-open]");
  if ((await section.locator("details").getAttribute("open")) === null) await section.getByText("เปิดรอบใหม่").click();
  await section.getByLabel("เปิดเป็น").selectOption({ label: `คาบสำรอง ${TITLE} (ผู้เรียนใช้สิทธิ์ที่เหลือ)` });
  await pickDate(section, "วันที่", day);
  await pickTime(section, "เริ่ม", start);
  await pickTime(section, "เลิก", end);
  await section.getByLabel("ที่นั่ง").fill(seats);
  await section.getByLabel("สถานที่").selectOption({ label: "สนามไดรฟ์ทดสอบ" });
  await section.getByRole("button", { name: "เปิดรอบสอน" }).click();
}

async function addLearner(key: "a" | "b" | "c", groupId: string, code: string) {
  const login = await createLogin(`pa-${key}`);
  const member = (await one<string>(
    `insert into public.members (club_id, user_id, full_name, first_name, last_name, phone, employee_code, email, status, applicant_type)
     values ($1, $2, $3, $4, 'ทดสอบ', $5, $6, $7, 'active', 'staff') returning id as v`,
    [clubId, login.id, `ผู้เรียน${key.toUpperCase()} ทดสอบ`, `ผู้เรียน${key.toUpperCase()}`, `08111500${code.slice(-2)}`, code, login.email],
  )) as string;
  await query("insert into public.profiles (id, display_name, phone) values ($1, $2, $3) on conflict (id) do nothing", [login.id, `ผู้เรียน${key.toUpperCase()} ทดสอบ`, `08111500${code.slice(-2)}`]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, login.id]);
  const booking = (await one<string>("select booking_id as v from hh69.book_rounds($1, array[$2]::uuid[], $3::jsonb, 1)", [
    cohortId,
    groupId,
    JSON.stringify({ emp_id: code, first_name: `ผู้เรียน${key.toUpperCase()}`, last_name: "ทดสอบ", phone: `08111500${code.slice(-2)}` }),
  ])) as string;
  learners[key] = { booking, login, member };
}

/** A group of 3 classes, 2 places each, on the same weekday as the others of its run. */
async function addGroup(clock: string) {
  return (await one<string>(
    `with at as (select ((now() at time zone 'Asia/Bangkok')::date + 3 + $2::time) at time zone 'Asia/Bangkok' as t)
     , r as (insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, weekdays)
             select $1, t, t + interval '1 hour', 'โปรทดสอบ', 'สนามทดสอบ', 2, array[extract(dow from t at time zone 'Asia/Bangkok')::smallint] from at returning id, starts_at, ends_at)
     , s as (insert into hh69.sessions (cohort_id, round_id, kind, session_index, starts_at, ends_at, capacity, min_to_run)
             select $1, r.id, 'regular', n, r.starts_at + (n - 1) * interval '7 days', r.ends_at + (n - 1) * interval '7 days', 2, 1 from r, generate_series(1, 3) n)
     select id as v from r`,
    [cohortId, clock],
  )) as string;
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    await db.query("insert into public.club_modules (club_id, module_key, enabled) values ($1, 'lessons', false)", [clubId]);
  });
  await query(
    "insert into public.members (club_id, user_id, full_name, phone, status) select $1, id, 'ผู้ดูแลทดสอบ E2E', '0812345678', 'active' from auth.users where email = $2",
    [clubId, admin.email],
  );
  await query("insert into public.lesson_booking_settings (club_id, coach_self_open, coach_open_max_seats) values ($1, true, 6)", [clubId]);
  await query("insert into public.lesson_venues (club_id, name, bay_count) values ($1, 'สนามไดรฟ์ทดสอบ', 6)", [clubId]);

  pro = await createLogin("pa-pro");
  await query("insert into public.profiles (id, display_name, phone) values ($1, 'โปร ประกาศ', '0812345671') on conflict (id) do nothing", [pro.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, pro.id]);
  await query("insert into public.lesson_coaches (club_id, full_name, nickname, user_id) values ($1, 'โปร ประกาศ', 'โปรประกาศ', $2)", [clubId, pro.id]);

  // 4 classes each, 3 in the group: one credit left. Learners may cancel, move and book make-up classes.
  cohortId = (await one<string>(
    `insert into hh69.cohorts (club_id, title, slug, session_count, is_published, is_test, mode, require_nickname, require_member_no, require_line_id,
       self_cancel_enabled, self_move_enabled, makeup_self_book_enabled)
     values ($1, $2, 'e2e-place-alerts', 4, true, false, 'open', false, false, false, true, true, true) returning id as v`,
    [clubId, TITLE],
  )) as string;
  // Two groups of the same run: 17:00 (A and B) and 19:00 (C).
  const early = await addGroup("17:00");
  const late = await addGroup("19:00");
  await addLearner("a", early, "774001");
  await addLearner("b", early, "774002");
  await addLearner("c", late, "774003");
  expect([await credit("a"), await credit("b"), await credit("c")]).toEqual([1, 1, 1]);
});

test.afterAll(async () => {
  await withDb(cleanup);
});

test("staff switch on both notices for the project", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=settings`);
  const rules = page.locator("#learner-rules");
  await rules.getByText("กติกาสำหรับผู้เรียน", { exact: true }).click();
  for (const name of [/^ประกาศที่ว่างเมื่อมีคนยกเลิก/, /^ประกาศคาบสำรองที่เปิดใหม่/]) {
    const box = rules.getByRole("checkbox", { name });
    await expect(box).not.toBeChecked();
    await box.check();
  }
  await Promise.all([page.waitForURL(/status=cohort-saved/), page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click()]);
  expect(await query("select announce_free_places, announce_new_classes, self_move_enabled from hh69.cohorts where id = $1", [cohortId])).toEqual([
    { announce_free_places: true, announce_new_classes: true, self_move_enabled: true },
  ]);
});

test("a learner cancels; another learner of the run is told, opens the notice and takes the place", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, learners.a.login);
  await page.goto("/member/classes/move");
  // A turns nothing off: they see the setting and the board has no free place for them yet.
  await expect(page.getByRole("button", { name: "ปิดการแจ้งเตือนที่ว่าง" })).toBeVisible();
  await confirm(page, page.getByRole("button", { name: /^ยกเลิกคาบ/ }).nth(1), "ยกเลิกคาบนี้");
  await expect(page.getByText("ยกเลิกคาบแล้ว")).toBeVisible();

  // B is in that class already, A left it: only C is told.
  await expect.poll(async () => (await notices("c")).length).toBe(1);
  expect(await notices("a")).toEqual([]);
  expect(await notices("b")).toEqual([]);
  const [told] = await notices("c");
  expect(told.body).toMatch(/^มีที่ว่างจากการยกเลิก .+ · ว่าง 1 ที่$/);
  expect(told.link).toBe(`/member/classes/move#open-${learners.c.booking}`);

  await signIn(page, learners.c.login);
  await page.goto("/member#inbox");
  const notice = page.locator("li", { hasText: "มีที่ว่างให้ลงเรียน" }).first();
  await expect(notice).toContainText("มีที่ว่างจากการยกเลิก");
  await notice.getByRole("link", { name: "ดูรายละเอียด" }).click();
  await expect(page).toHaveURL(new RegExp(`/member/classes/move#open-${learners.c.booking}$`));
  const open = page.locator("[data-open-places]");
  await expect(open).toContainText("ที่ว่างให้ลงตอนนี้");
  await expect(open).toContainText("เหลือสิทธิ์ 1 ครั้ง");
  const place = open.locator("button", { hasText: "17:00" });
  await expect(place).toHaveCount(1);
  await shot(page, "learner-open-places-375");
  expect(await confirm(page, place, "จองคาบนี้")).toContain("ใช้สิทธิ์ 1 ครั้ง");
  await expect(page.getByText("จองคาบเรียนแล้ว")).toBeVisible();
  expect(await credit("c")).toBe(0);
  // Taken: nothing left to show.
  await expect(page.locator("[data-open-places]")).toHaveCount(0);
});

test("an instructor opens a make-up class: everyone who could take it is told, once", async ({ page }) => {
  // B turns the notices off first.
  await signIn(page, learners.b.login);
  await page.goto("/member/classes/move");
  await page.getByRole("button", { name: "ปิดการแจ้งเตือนที่ว่าง" }).click();
  await expect(page.getByText("ปิดการแจ้งเตือนที่ว่างแล้ว")).toBeVisible();
  await expect(page.getByRole("button", { name: "เปิดการแจ้งเตือนที่ว่าง" })).toBeVisible();

  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await openClass(page, "10:00", "11:00", "2");
  await expect(page.getByText("เปิดคาบสำรองแล้ว และแจ้งผู้เรียนที่ลงได้แล้ว", { exact: false })).toBeVisible();

  // A: 2 credits (cancelled in time). C: no credit, but a class they can still move. B: turned off.
  await expect.poll(async () => (await notices("a")).length).toBe(1);
  expect((await notices("a"))[0].body).toMatch(/^คาบสำรองเปิดใหม่ .+ · โปรประกาศ · ว่าง 2 ที่$/);
  expect(await notices("b")).toEqual([]);
  // C's first notice is unread and under 30 minutes old: the new class is a second line of it.
  const forC = await notices("c");
  expect(forC).toHaveLength(1);
  expect(forC[0].body.split("\n")).toHaveLength(2);
  expect(await one<string>("select string_agg(cause || ':' || reached, ',' order by created_at) as v from hh69.place_alerts where cohort_id = $1", [cohortId])).toBe("freed:1,new:2");

  // C sees it among the places, with no credit: moving a class there is the way.
  await signIn(page, learners.c.login);
  await page.goto(`/member/classes/move#open-${learners.c.booking}`);
  const open = page.locator("[data-open-places]");
  await expect(open).toContainText("ไม่มีสิทธิ์เหลือ");
  await expect(open).toContainText("คาบสำรอง");
  await shot(page, "learner-open-places-no-credit-375");
});
