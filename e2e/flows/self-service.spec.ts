import { expect, type Page, test } from "@playwright/test";
import pg from "pg";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { localStack } from "../support/local-env";

/**
 * Learners looking after their own project classes: staff set the rules, a learner queues for a full
 * class, gets it when someone cancels, moves group; staff hand out what the system does not; and
 * instructor codes. Local database only.
 */

const TITLE = "E2E โครงการดูแลเอง";
const SHOTS = process.env.E2E_SHOTS;

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let cohortId: string;
let early: string; // group 17:00
let late: string; // group 19:00, same day: same run
let nextDay: string; // another run
let me: Login;
let other: Login;
const booking = { friend: "", me: "", other: "", partner: "" };

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => (await db.query(sql, params)).rows as T[]);
const one = async <T>(sql: string, params: unknown[] = []) => (await query<{ v: T }>(sql, params))[0]?.v;

const credit = (id: string) => one<number>("select 3 - hh69.seats_used($1) as v", [id]);
const balance = (id: string) => one<number>("select coalesce(sum(delta_sessions), 0)::int as v from public.lesson_entitlement_events where applicant_booking_id = $1", [id]);
const session = (round: string, index: number) => one<string>("select id as v from hh69.sessions where round_id = $1 and session_index = $2", [round, index]);
const inClass = async (round: string, index: number) =>
  one<string>(
    "select coalesce(string_agg(b.first_name, ',' order by b.first_name), '') as v from hh69.seats st join hh69.sessions s on s.id = st.session_id join hh69.bookings b on b.id = st.booking_id where s.round_id = $1 and s.session_index = $2 and st.status <> 'cancelled'",
    [round, index],
  );
const waits = (status: string) => one<number>("select count(*)::int as v from hh69.waits where cohort_id = $1 and status = $2", [cohortId, status]);
const notices = (userId: string, title: string) =>
  one<number>("select count(*)::int as v from public.member_notifications n join public.members m on m.id = n.member_id where m.user_id = $1 and n.subject like $2 || '%'", [userId, title]);

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Presses a ConfirmSubmitButton and its confirm button; gives back what the window said. */
async function confirm(page: Page, button: ReturnType<Page["locator"]>, label: string) {
  await button.click();
  const dialog = page.locator("dialog[open]");
  const said = await dialog.innerText();
  await dialog.getByRole("button", { exact: true, name: label }).click();
  return said;
}

async function noSideScroll(page: Page, name: string) {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ height: 900, width });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} at ${width}px`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ fullPage: true, path: `${SHOTS}/${name}-${width}.png` });
  }
}

async function member(prefix: string, first: string, code: string, phone: string): Promise<Login> {
  const login = await createLogin(prefix);
  await query(
    `insert into public.members (club_id, user_id, full_name, first_name, last_name, phone, employee_code, email, status, applicant_type)
     values ($1, $2, $3 || ' ทดสอบ', $3, 'ทดสอบ', $4, $5, $6, 'active', 'staff')`,
    [clubId, login.id, first, phone, code, login.email],
  );
  await query("insert into public.profiles (id, display_name, phone) values ($1, $2, $3) on conflict (id) do nothing", [login.id, `${first} ทดสอบ`, phone]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, login.id]);
  return login;
}

async function group(days: number, hour: string) {
  return one<string>(
    `with at as (select ((now() at time zone 'Asia/Bangkok')::date + $2::int + $3::time) at time zone 'Asia/Bangkok' as t)
     , r as (insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, weekdays)
             select $1, t, t + interval '1 hour', 'โปรทดสอบ', 'สนามทดสอบ', 2, array[extract(dow from t at time zone 'Asia/Bangkok')::smallint] from at returning id, starts_at, ends_at)
     , s as (insert into hh69.sessions (cohort_id, round_id, kind, session_index, starts_at, ends_at, capacity)
             select $1, r.id, 'regular', n, r.starts_at + (n - 1) * interval '7 days', r.ends_at + (n - 1) * interval '7 days', 2 from r, generate_series(1, 3) n)
     select id as v from r`,
    [cohortId, days, hour],
  );
}

const apply = (round: string, code: string, first: string, phone: string) =>
  one<string>("select booking_id as v from hh69.book_rounds($1, array[$2]::uuid[], $3::jsonb, 1)", [
    cohortId,
    round,
    JSON.stringify({ emp_id: code, first_name: first, last_name: "ทดสอบ", phone }),
  ]);

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    // As on the live site: club courses closed to members. A project's learners are not affected.
    await db.query("insert into public.club_modules (club_id, module_key, enabled) values ($1, 'lessons', false)", [clubId]);
  });
  me = await member("me", "ฉันเอง", "772001", "0811130001");
  other = await member("other", "อีกคน", "772002", "0811130002");
  [{ id: cohortId }] = await query<{ id: string }>(
    "insert into hh69.cohorts (club_id, title, slug, session_count, is_published, is_test, mode, require_nickname, require_member_no, require_line_id) values ($1, $2, 'e2e-self', 3, true, false, 'open', false, false, false) returning id",
    [clubId, TITLE],
  );
  early = await group(4, "17:00");
  late = await group(4, "19:00");
  nextDay = await group(5, "17:00");
  booking.me = await apply(early, "772001", "ฉันเอง", "0811130001");
  booking.friend = await apply(early, "772003", "คู่ฉัน", "0811130003");
  booking.other = await apply(late, "772002", "อีกคน", "0811130002");
  booking.partner = await apply(late, "772004", "คู่เขา", "0811130004");
  expect(await inClass(late, 1)).toBe("คู่เขา,อีกคน");
});

test("everything is off until staff turn it on, and staff set every rule on the settings page", async ({ page }) => {
  await signIn(page, me);
  await page.goto("/member/classes/move");
  await expect(page.getByText("โครงการนี้เจ้าหน้าที่เป็นผู้จัดคาบให้")).toBeVisible();
  await expect(page.getByRole("link", { name: /^ย้ายคาบ/ })).toHaveCount(0);

  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=settings`);
  // The rules are a folded section of the settings tab, saved with the rest by one button.
  const rules = page.locator("#learner-rules");
  await rules.getByText("กติกาสำหรับผู้เรียน", { exact: true }).click();
  for (const name of [/^ย้ายกลุ่มและย้ายคาบเอง/, /^ยกเลิกคาบเอง/, /^รอคิวเมื่อเต็ม/]) {
    await expect(rules.getByRole("checkbox", { name })).not.toBeChecked();
    await rules.getByRole("checkbox", { name }).check();
  }
  await expect(rules.locator('input[name="cancel_cutoff_hours"]')).toHaveValue("12");
  await rules.locator('input[name="move_cutoff_hours"]').fill("20");
  await rules.locator('input[name="checkin_open_minutes"]').fill("45");
  await noSideScroll(page, "rules");
  await Promise.all([page.waitForURL(/status=cohort-saved/), page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click()]);
  await expect(page.getByText("บันทึกการตั้งค่าแล้ว")).toBeVisible();
  expect(await query("select self_move_enabled, self_cancel_enabled, waitlist_enabled, move_scope, move_cutoff_hours::int, checkin_open_minutes::int, title from hh69.cohorts where id = $1", [cohortId])).toEqual([
    { checkin_open_minutes: 45, move_cutoff_hours: 20, move_scope: "same_period", self_cancel_enabled: true, self_move_enabled: true, title: TITLE, waitlist_enabled: true },
  ]);

  // Sets of groups are offered only when staff choose them by hand.
  await expect(rules.getByText("ชุดที่ย้ายหากันได้", { exact: true })).toBeHidden();
  await rules.getByRole("radio", { name: /^กลุ่มที่เลือกไว้/ }).check();
  await expect(rules.getByText("ชุดที่ย้ายหากันได้", { exact: true })).toBeVisible();
  await expect(rules.locator('select[name^="move_set:"]')).toHaveCount(3);
});

test("a full class: queue for it, keep the old one, and get it when someone cancels", async ({ page }) => {
  await signIn(page, me);
  await page.goto("/member");
  await page.locator("#project-lessons").getByRole("link", { name: /ย้าย/ }).first().click();
  await expect(page).toHaveURL(/\/member\/classes\/move/);
  await expect(page.getByRole("heading", { name: "คาบของฉัน" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("อีกคน");
  await noSideScroll(page, "move-own");

  await page.getByRole("link", { name: /^ย้ายคาบ/ }).first().click();
  await expect(page.getByRole("heading", { name: "เลือกคาบใหม่" })).toBeVisible();
  await noSideScroll(page, "move-pick");
  // Another run is not on the board at all.
  const mine = page.locator("button", { hasText: "19:00" });
  await expect(mine).toHaveCount(3);
  await expect(page.locator("body")).not.toContainText("คู่เขา");
  const said = await confirm(page, mine.first(), "เข้าคิว");
  expect(said).toContain("คุณจะเป็นคิวที่ 1");
  expect(said).toContain("ยังเป็นของคุณจนกว่าจะได้ที่ใหม่");
  await expect(page.getByText("เข้าคิวแล้ว ได้ที่เมื่อไรจะมีแจ้งเตือน")).toBeVisible();
  await expect(page.getByText("คิวที่ 1", { exact: true })).toBeVisible();
  expect([await waits("waiting"), await inClass(early, 1), await credit(booking.me)]).toEqual([1, "คู่ฉัน,ฉันเอง", 0]);

  // Staff see the queue on the calendar's class panel and on the project's tab.
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=waits`);
  await expect(page.locator("#waits")).toContainText("ฉันเอง ทดสอบ");
  await expect(page.getByRole("button", { name: /^จัดให้เรียน/ })).toHaveCount(0);
  await noSideScroll(page, "waits");
  await page.goto(`/admin/lessons?tab=calendar&class=${await session(late, 1)}`);
  await expect(page.getByRole("heading", { name: "คิวรอ 1 คน" })).toBeVisible();
  await expect(page.locator("body")).toContainText("รอ 1");

  await signIn(page, other);
  await page.goto("/member/classes/move");
  const cancelled = await confirm(page, page.getByRole("button", { name: /^ยกเลิกคาบ/ }).first(), "ยกเลิกคาบนี้");
  expect(cancelled).toContain("ได้สิทธิ์คืน 1 ครั้ง");
  await expect(page.getByText("ยกเลิกคาบแล้ว")).toBeVisible();

  expect([await inClass(late, 1), await inClass(early, 1)]).toEqual(["คู่เขา,ฉันเอง", "คู่ฉัน"]);
  expect([await credit(booking.me), await credit(booking.other), await balance(booking.me), await balance(booking.other)]).toEqual([0, 1, 0, 1]);
  expect([await waits("seated"), await notices(me.id, "ถึงคิวของคุณแล้ว")]).toEqual([1, 1]);
});

test("a free class is taken at once with the class that came back", async ({ page }) => {
  await signIn(page, other);
  await page.goto("/member/classes/move");
  await page.getByRole("link", { name: "ใช้สิทธิ์ที่เหลือ" }).click();
  const free = page.locator("button", { hasText: "17:00" }).filter({ hasText: "ว่าง 1 ที่" });
  await expect(free).toHaveCount(1);
  expect(await confirm(page, free, "จองคาบนี้")).toContain("ใช้สิทธิ์ 1 ครั้ง");
  await expect(page.getByText("จองคาบเรียนแล้ว")).toBeVisible();
  expect([await inClass(early, 1), await credit(booking.other), await balance(booking.other)]).toEqual(["คู่ฉัน,อีกคน", 0, 0]);
});

test("the whole group moves at once when there is a place, only within the same run", async ({ page }) => {
  await signIn(page, other);
  await page.goto("/member/classes/move");
  const groups = page.locator("section").filter({ has: page.getByRole("heading", { name: "ย้ายทั้งกลุ่ม" }) }).last();
  await expect(groups.locator("ul.divide-y > li")).toHaveCount(2);
  await expect(groups.getByRole("button", { name: /^เข้าคิวกลุ่ม/ })).toHaveCount(1);

  // The friend leaves the project: the 17:00 group has a place.
  await withDb(async (db) => {
    const adminId = (await db.query<{ id: string }>("select id from auth.users where email = $1", [admin.email])).rows[0].id;
    await db.query("begin");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: adminId })]);
    await db.query("select hh69.cancel_booking($1, 'e2e')", [booking.friend]);
    await db.query("commit");
  });
  await page.reload();
  expect(await confirm(page, groups.getByRole("button", { name: /^ย้ายไปกลุ่ม/ }), "ย้ายกลุ่ม")).toContain("สนามทดสอบ");
  await expect(page.getByText("ย้ายกลุ่มแล้ว")).toBeVisible();
  expect(await query("select round_id from hh69.bookings where id = $1", [booking.other])).toEqual([{ round_id: early }]);
  expect(await query("select booked::int from hh69.rounds where cohort_id = $1 order by starts_at", [cohortId])).toEqual([{ booked: 2 }, { booked: 1 }, { booked: 0 }]);
  expect([await credit(booking.other), await balance(booking.other)]).toEqual([0, 0]);
  expect(nextDay).toBeTruthy();
});

test("a late cancellation says so first and uses the class up", async ({ page }) => {
  await query("update hh69.cohorts set cancel_cutoff_hours = 168 where id = $1", [cohortId]);
  await signIn(page, other);
  await page.goto("/member/classes/move");
  const said = await confirm(page, page.getByRole("button", { name: /^ยกเลิกคาบ/ }).first(), "ยกเลิกคาบนี้");
  expect(said).toContain("จะเสียสิทธิ์ 1 ครั้ง");
  await expect(page.getByText("เลยกำหนดคืนสิทธิ์ จึงใช้สิทธิ์ไป 1 ครั้ง")).toBeVisible();
  expect([await credit(booking.other), await balance(booking.other)]).toEqual([0, 0]);
  // The member page counts it as used too.
  await page.goto("/member");
  await expect(page.locator("#project-lessons")).toBeVisible();
  await expect(page.locator("#project-lessons")).not.toContainText("ยังไม่ได้ลงคาบ");
  await query("update hh69.cohorts set cancel_cutoff_hours = 12 where id = $1", [cohortId]);

  // Staff may forgive it, once.
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=waits`);
  await expect(page.getByText("ยกเลิกช้า ไม่คืนสิทธิ์")).toBeVisible();
  await noSideScroll(page, "waits-late");
  await confirm(page, page.getByRole("button", { name: "คืนสิทธิ์: อีกคน ทดสอบ" }), "คืนสิทธิ์");
  await expect(page.getByText("คืนสิทธิ์ 1 ครั้งให้แล้ว")).toBeVisible();
  await expect(page.getByRole("button", { name: /^คืนสิทธิ์/ })).toHaveCount(0);
  expect([await credit(booking.other), await balance(booking.other), await notices(other.id, "ได้สิทธิ์เรียนคืน")]).toEqual([1, 1, 1]);
  await signIn(page, other);
  await page.goto("/member");
  await expect(page.locator("#project-lessons")).toContainText("ยังไม่ได้ลงคาบ 1 ครั้ง");
});

test("too close to the class the system leaves it to staff, who hand it out with one press", async ({ page }) => {
  // The learner queues for the partner's second class while there is time, then it is too close.
  const seat = await one<string>("select id as v from hh69.seats where session_id = $1 and booking_id = $2 and status = 'booked'", [await session(late, 2), booking.partner]);
  const mySeat = await one<string>("select st.id as v from hh69.seats st where st.session_id = $1 and st.booking_id = $2 and st.status = 'booked'", [await session(early, 2), booking.me]);
  // First: a change of the rules runs the queue at once.
  await query("update hh69.cohorts set waitlist_auto_hours = 168, self_move_enabled = true where id = $1", [cohortId]);
  await query("insert into hh69.waits (cohort_id, booking_id, session_id, give_up_seat) values ($1, $2, $3, $4)", [cohortId, booking.me, await session(late, 2), mySeat]);
  await query("update hh69.sessions set starts_at = now() + interval '30 hours', ends_at = now() + interval '31 hours' where id = $1", [await session(late, 2)]);
  await query("update hh69.seats set status = 'cancelled', cancelled_at = now() where id = $1", [seat]);
  expect(await waits("waiting")).toBe(1);

  await signIn(page, admin);
  await page.goto("/admin/lessons?tab=calendar");
  await page.getByRole("link", { name: "ไปจัดคิว" }).click();
  await expect(page.getByRole("heading", { name: "รอเจ้าหน้าที่จัด" })).toBeVisible();
  await expect(page.getByText("เหลือไม่ถึง 168 ชม. ก่อนเรียน")).toBeVisible();
  await page.getByRole("button", { name: "จัดให้เรียน: ฉันเอง ทดสอบ" }).click();
  await expect(page.getByText("ย้ายให้แล้ว ที่เดิมว่างให้คนอื่น")).toBeVisible();
  expect([await inClass(late, 2), await waits("waiting"), await credit(booking.me), await balance(booking.me)]).toEqual(["ฉันเอง", 0, 0, 0]);
  await expect(page.locator("#waits")).toContainText("ผู้เรียนเอง");
  await expect(page.locator("#waits")).toContainText("คิวรอ");
  await noSideScroll(page, "waits-history");
  await query("update hh69.cohorts set waitlist_auto_hours = 2 where id = $1", [cohortId]);
});

test("a queue joined at the very moment the place comes free is not forgotten", async () => {
  // Session 3 of the late group: the partner and one more; `me` queues while a cancellation is being saved.
  const target = await session(late, 3);
  await query("insert into hh69.seats (session_id, booking_id, source) select $1, $2, 'staff' where not exists (select 1 from hh69.seats where session_id = $1 and booking_id = $2 and status <> 'cancelled')", [target, booking.other]);
  expect(await inClass(late, 3)).toBe("คู่เขา,อีกคน");
  const seat = await one<string>("select id as v from hh69.seats where session_id = $1 and booking_id = $2 and status = 'booked'", [target, booking.partner]);
  const mySeat = await one<string>("select id as v from hh69.seats where session_id = $1 and booking_id = $2 and status = 'booked'", [await session(early, 3), booking.me]);
  const adminId = await one<string>("select id as v from auth.users where email = $1", [admin.email]);
  const open = async (user: string) => {
    const client = new pg.Client({ connectionString: localStack().dbUrl });
    await client.connect();
    await client.query("begin");
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: user })]);
    await client.query("set local role authenticated");
    return client;
  };
  const staff = await open(adminId);
  const learner = await open(me.id);
  try {
    await staff.query("select hh69.cancel_seat($1, 'พร้อมกัน')", [seat]);
    const asking = learner.query<{ r: string }>("select public.my_take_class($1, $2, $3, true) as r", [booking.me, target, mySeat]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await staff.query("commit");
    expect((await asking).rows[0].r).toMatch(/^(moved|waiting)$/);
    await learner.query("commit");
  } finally {
    await staff.end().catch(() => {});
    await learner.end().catch(() => {});
  }
  expect(await inClass(late, 3)).toBe("ฉันเอง,อีกคน");
  expect(await credit(booking.me)).toBe(0);
});

test("instructor codes: given in order per type, never two alike, and shown where staff look", async ({ page }) => {
  await signIn(page, admin);
  const type = async (code: string) => one<string>("select id as v from public.lesson_coach_types where club_id = $1 and code = $2", [clubId, code]);
  // The club starts with one type for everyone, TP/GI; staff may add others.
  expect(await query("select code from public.lesson_coach_types where club_id = $1", [clubId])).toEqual([{ code: "TP/GI" }]);
  await query("insert into public.lesson_coach_types (club_id, code, name) values ($1, 'GI', 'Golf Instructor')", [clubId]);
  const codes = () => query("select code from public.lesson_coach_codes where club_id = $1 order by code", [clubId]);
  for (const [name, letters, code] of [
    ["โปรหนึ่ง ทดสอบ", "TP/GI", "PEAGC-TP/GI-01"],
    ["โปรสอง ทดสอบ", "TP/GI", "PEAGC-TP/GI-02"],
    ["ครูหนึ่ง ทดสอบ", "GI", "PEAGC-GI-01"],
  ]) {
    await query("insert into public.lesson_coaches (club_id, full_name) values ($1, $2)", [clubId, name]);
    await page.goto("/admin/lessons?tab=coaches");
    const added = page.locator('details[id^="coach-"]', { hasText: name });
    await added.locator("summary").first().click();
    await added.locator('select[name="coachTypeId"]').selectOption(await type(letters));
    await expect(added).toContainText(`จะได้รหัส ${code}`);
    await added.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
    await expect(added.locator("summary").first()).toContainText(code);
  }
  await noSideScroll(page, "coach-codes");

  // A number someone else has: refused, with the reason, and nothing changes.
  const row = page.locator('details[id^="coach-"]', { hasText: "โปรสอง ทดสอบ" });
  await row.locator("summary").first().click();
  await row.locator('input[name="coachCodeNo"]').fill("1");
  await row.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect(page.getByText("บันทึกข้อมูลผู้สอนแล้ว แต่รหัสยังไม่เปลี่ยน")).toBeVisible();
  expect(await codes()).toEqual([{ code: "PEAGC-GI-01" }, { code: "PEAGC-TP/GI-01" }, { code: "PEAGC-TP/GI-02" }]);

  // Another prefix changes every code at once; the class panel shows it next to the instructor.
  const format = page.locator("#instructor-codes");
  await format.locator("summary").first().click();
  await format.locator('input[name="prefix"]').fill("golf");
  await format.getByRole("button", { name: "บันทึกคำนำหน้า" }).click();
  await expect(page.getByText("บันทึกคำนำหน้าแล้ว")).toBeVisible();
  expect(await codes()).toEqual([{ code: "GOLF-GI-01" }, { code: "GOLF-TP/GI-01" }, { code: "GOLF-TP/GI-02" }]);
  await query("update hh69.sessions set coach_id = (select coach_id from public.lesson_coach_codes where club_id = $1 and code = 'GOLF-TP/GI-01') where id = $2", [clubId, await session(late, 1)]);
  await page.goto(`/admin/lessons?tab=calendar&class=${await session(late, 1)}`);
  await expect(page.getByText("GOLF-TP/GI-01")).toBeVisible();
  await query("update public.lesson_coach_code_settings set prefix = 'PEAGC' where club_id = $1", [clubId]);
});
