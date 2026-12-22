import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * Classes outside a group's schedule: an extra class for a whole group from the lesson calendar, a
 * make-up for an absence, and staff looking at the club as one member. Local database only.
 */

const TITLE = "E2E โครงการคาบเพิ่ม";
const SESSIONS = 3;

let admin: { email: string; password: string };
let adminId: string;
let clubId: string;
let cohortId: string;
let group: string;
let learner: { email: string; id: string; password: string };
let memberId: string;
const booking: Record<"friend" | "member" | "other", string> = { friend: "", member: "", other: "" };

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => (await db.query(sql, params)).rows as T[]);

/** Runs one statement as a signed-in user, the way the app's session does. */
const as = <T extends Record<string, unknown>>(userId: string, sql: string, params: unknown[] = []) =>
  withDb(async (db) => {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: userId })]);
    await db.query("set local role authenticated");
    const { rows } = await db.query(sql, params);
    await db.query("commit");
    return rows as T[];
  });

const credit = async (id: string) => (await query<{ left: number }>("select $2::int - hh69.seats_used($1) as left", [id, SESSIONS]))[0].left;
/** What the append-only history adds up to: always the same as the credit left. */
const balance = async (id: string) =>
  (await query<{ n: number }>("select coalesce(sum(delta_sessions), 0)::int as n from public.lesson_entitlement_events where applicant_booking_id = $1", [id]))[0].n;
const day = async (offset: number) =>
  (await query<{ d: string }>("select to_char((now() at time zone 'Asia/Bangkok')::date + $1::int, 'YYYY-MM-DD') as d", [offset]))[0].d;
const extraClasses = () =>
  query<{ capacity: number; coach_name: string; is_extra: boolean; location: string; seated: number }>(
    `select s.is_extra, s.capacity::int, s.coach_name, s.location, (select count(*)::int from hh69.seats st where st.session_id = s.id and st.status <> 'cancelled') as seated
       from hh69.sessions s where s.cohort_id = $1 and s.kind = 'makeup' and s.status = 'scheduled' order by s.starts_at`,
    [cohortId],
  );

async function addGroup(days: number) {
  const [row] = await query<{ id: string }>(
    `insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, weekdays)
     values ($1, ((now() at time zone 'Asia/Bangkok')::date + $2::int + time '17:00') at time zone 'Asia/Bangkok',
             ((now() at time zone 'Asia/Bangkok')::date + $2::int + time '18:00') at time zone 'Asia/Bangkok', 'โปรคาบเพิ่ม', 'สนามคาบเพิ่ม', 2,
             array[extract(dow from (now() at time zone 'Asia/Bangkok')::date + $2::int)::smallint]) returning id`,
    [cohortId, days],
  );
  return row.id;
}

async function apply(roundId: string, code: string, first: string, last: string, phone: string) {
  const [row] = await query<{ booking_id: string }>("select booking_id from hh69.book_rounds($1, array[$2]::uuid[], $3::jsonb, 1)", [
    cohortId,
    roundId,
    JSON.stringify({ emp_id: code, first_name: first, last_name: last, phone }),
  ]);
  return row.booking_id;
}

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    adminId = (await db.query<{ id: string }>("select id from auth.users where email = $1", [admin.email])).rows[0].id;
  });
  learner = await createLogin("extra");
  [{ id: memberId }] = await query<{ id: string }>(
    `insert into public.members (club_id, user_id, full_name, first_name, last_name, phone, employee_code, email, status, applicant_type)
     values ($1, $2, 'คาบเพิ่ม สมาชิก', 'คาบเพิ่ม', 'สมาชิก', '0811120001', '771001', $3, 'active', 'staff') returning id`,
    [clubId, learner.id, learner.email],
  );
  await query("insert into public.profiles (id, display_name, phone) values ($1, 'คาบเพิ่ม สมาชิก', '0811120001') on conflict (id) do nothing", [learner.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, learner.id]);
  [{ id: cohortId }] = await query<{ id: string }>(
    "insert into hh69.cohorts (club_id, title, slug, session_count, is_published, is_test, mode, require_nickname, require_member_no, require_line_id) values ($1, $2, 'e2e-extra', $3, true, false, 'open', false, false, false) returning id",
    [clubId, TITLE, SESSIONS],
  );
  group = await addGroup(3);
  const second = await addGroup(5);
  booking.member = await apply(group, "771001", "คาบเพิ่ม", "สมาชิก", "0811120001");
  booking.friend = await apply(group, "771002", "คู่เรียน", "ทดสอบ", "0811120002");
  booking.other = await apply(second, "771003", "คนละกลุ่ม", "ทดสอบ", "0811120003");
});

test("an extra class for a whole group: opened from the calendar menu, nobody's credit is used", async ({ page }) => {
  await signIn(page, admin);
  // The classes come first, as staff do it.
  await page.goto(`/admin/enroll/${cohortId}?tab=sessions`);
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);
  expect([await credit(booking.member), await credit(booking.friend), await credit(booking.other)]).toEqual([0, 0, 0]);

  await page.goto("/admin/lessons?tab=create");
  await page.getByRole("link", { name: /^ผู้เรียนของโครงการรับสมัคร/ }).click();
  await expect(page.locator("select").first()).toHaveValue(cohortId);
  // Everyone has all their classes, so a make-up is closed to them and the page says why.
  await expect(page.getByText("ยังไม่มีใครมีสิทธิ์คงเหลือ")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /คู่เรียน/ })).toBeDisabled();

  await page.getByRole("radio", { name: /^คาบพิเศษ/ }).check();
  const box = page.locator("li").filter({ has: page.getByRole("checkbox", { name: /^ทั้งกลุ่ม/ }) }).filter({ hasText: "คู่เรียน" }).first();
  await box.getByRole("checkbox", { name: /^ทั้งกลุ่ม/ }).check();
  await expect(page.locator('input[name="capacity"]')).toHaveValue("2");
  await pickDate(page, "วันที่", await day(4));
  await pickTime(page, "เวลาเริ่ม", "09:00");
  await pickTime(page, "เวลาเลิก", "10:00");
  await Promise.all([page.waitForURL(/status=project-class-created/), page.getByRole("button", { name: "สร้างคาบและลงชื่อ 2 คน" }).click()]);

  // The group's own instructor and place came along.
  expect(await extraClasses()).toEqual([{ capacity: 2, coach_name: "โปรคาบเพิ่ม", is_extra: true, location: "สนามคาบเพิ่ม", seated: 2 }]);
  expect([await credit(booking.member), await balance(booking.member)]).toEqual([0, 0]);
});

test("someone who does not fit stops the whole class, and the form keeps what was filled in", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/lessons?tab=create&for=project&project=${cohortId}&date=${await day(4)}&time=09:30`);
  await page.getByRole("radio", { name: /^คาบพิเศษ/ }).check();
  await page.getByRole("checkbox", { name: /คู่เรียน/ }).check();
  await page.getByRole("checkbox", { name: /คนละกลุ่ม/ }).check();
  await page.locator('input[name="location"]').fill("สนามใหม่");
  await page.getByRole("button", { name: "สร้างคาบและลงชื่อ 2 คน" }).click();
  await expect(page.locator("label").filter({ hasText: "คู่เรียน" })).toContainText("ผู้เรียนมีคาบอื่นในเวลาเดียวกัน");
  await expect(page.locator('input[name="location"]')).toHaveValue("สนามใหม่");
  await expect(page.getByRole("checkbox", { name: /คนละกลุ่ม/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /^คาบพิเศษ/ })).toBeChecked();
  expect(await extraClasses()).toHaveLength(1);
});

test("an absence can be made up once: grant, place, and no taking back after it is used", async ({ page }) => {
  await query("update hh69.sessions set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where round_id = $1 and session_index = 1", [group]);
  await query("update hh69.seats set status = 'absent' where booking_id = $1 and session_id = (select id from hh69.sessions where round_id = $2 and session_index = 1)", [booking.member, group]);
  const week = (await query<{ d: string }>("select to_char(date_trunc('week', (now() - interval '2 hours') at time zone 'Asia/Bangkok'), 'YYYY-MM-DD') as d"))[0].d;

  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=sessions&week=${week}`);
  await Promise.all([page.waitForURL(/status=s-makeup-granted/), page.getByRole("button", { name: "ให้สิทธิ์ชดเชย" }).click()]);
  await expect(page.getByText("ได้สิทธิ์ชดเชยแล้ว")).toBeVisible();
  expect([await credit(booking.member), await balance(booking.member)]).toEqual([1, 1]);

  await page.goto(`/admin/lessons?tab=create&for=project&project=${cohortId}`);
  await page.getByRole("checkbox", { name: /คาบเพิ่ม สมาชิก/ }).check();
  await expect(page.getByRole("checkbox", { name: /คู่เรียน/ })).toBeDisabled();
  await pickDate(page, "วันที่", await day(6));
  await pickTime(page, "เวลาเริ่ม", "10:00");
  await pickTime(page, "เวลาเลิก", "11:00");
  await Promise.all([page.waitForURL(/status=project-class-created/), page.getByRole("button", { name: "สร้างคาบและลงชื่อ 1 คน" }).click()]);
  expect([await credit(booking.member), await balance(booking.member)]).toEqual([0, 0]);

  await page.goto(`/admin/enroll/${cohortId}?tab=sessions&week=${week}`);
  await Promise.all([page.waitForURL(/status=s-makeup-used/), page.getByRole("button", { name: "ถอนสิทธิ์ชดเชย" }).click()]);
  // Ticking them as present after all would also give one class too many.
  const [seat] = await query<{ id: string }>("select id from hh69.seats where booking_id = $1 and makeup_granted_at is not null", [booking.member]);
  expect((await as<{ r: string }>(adminId, "select hh69.mark_attendance($1, 'attended') as r", [seat.id]))[0].r).toBe("makeup-used");
  expect(await credit(booking.member)).toBe(0);
});

test("the member sees both classes; staff see the same page and can press nothing on it", async ({ browser, page }) => {
  const check = async (view: Page) => {
    const section = view.locator("#project-lessons");
    await expect(section).toContainText(TITLE);
    await section.getByText(/^ดูทั้งหมด 5 คาบ/).click();
    await expect(section.getByRole("listitem").filter({ hasText: "คาบพิเศษ" }).last()).toBeVisible();
    await expect(section.getByRole("listitem").filter({ hasText: "คาบสำรอง" }).last()).toBeVisible();
    await expect(section).toContainText("ขาด · ได้สิทธิ์ชดเชย");
  };
  await signIn(page, learner);
  await page.goto("/member");
  await check(page);
  // The card: the club's name on one line at every width, and nothing on it that is not known.
  const cardBox = page.getByRole("region", { name: "บัตรสมาชิก" });
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ height: 800, width });
    expect((await cardBox.getByText("ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค").boundingBox())?.height).toBeLessThan(24);
    await expect(page.locator("#me")).not.toContainText("ยังไม่ระบุ");
    await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toHaveCount(1); // the other one is hidden at this width
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toBeInViewport();
  }

  const staff = await (await browser.newContext()).newPage();
  await signIn(staff, admin);
  await staff.goto("/admin/members");
  const row = staff.locator(`#member-${memberId}`);
  await row.getByRole("button", { name: /ตัวเลือกเพิ่มเติม/ }).click(); // the row's other links are under "⋯"
  await row.getByRole("link", { name: /ดูแบบสมาชิก/ }).click();
  await expect(staff).toHaveURL(new RegExp(`/admin/members/${memberId}/view`));
  await expect(staff.getByText("ดูแบบสมาชิก: คาบเพิ่ม สมาชิก")).toBeVisible();
  await check(staff);
  const view = staff.locator("[data-look-only]");
  expect(await view.locator("button:enabled, input:enabled, select:enabled").count()).toBe(0);
  await view.locator('a[href^="/"]:visible').first().click();
  await expect(staff.getByRole("status").filter({ hasText: "ดูได้อย่างเดียว" })).toBeVisible();
  await expect(staff).toHaveURL(new RegExp(`/admin/members/${memberId}/view`));
  await staff.context().close();
});

test("the day board: staff and instructors see every name, a learner only their own", async ({ browser, page }) => {
  const extraDay = await day(4);
  // The group's first class was two hours ago and the friend is not ticked yet.
  const started = (await query<{ d: string }>("select to_char((now() - interval '2 hours') at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as d"))[0].d;
  await signIn(page, admin);
  await page.goto("/admin/lessons");
  await page.getByRole("link", { name: "วันนี้ใครเรียน" }).first().click();
  await expect(page).toHaveURL(/tab=today/);
  await page.goto(`/admin/lessons?tab=today&date=${started}`);
  await expect(page.getByText("1 คนยังไม่สมัครสมาชิก")).toBeVisible();
  await expect(page.locator("li").filter({ hasText: "คู่เรียน ทดสอบ" }).last()).toContainText("ยังไม่สมัครสมาชิก");
  await Promise.all([page.waitForURL(/status=day-marked/), page.getByRole("button", { name: "มา: คู่เรียน ทดสอบ" }).click()]);
  expect(await query("select st.status from hh69.seats st join hh69.sessions s on s.id = st.session_id where st.booking_id = $1 and s.round_id = $2 and s.session_index = 1", [booking.friend, group])).toEqual([{ status: "attended" }]);

  // The same from the calendar: absent, a make-up, and the panel stays open with the result.
  const [past] = await query<{ id: string }>("select id from hh69.sessions where round_id = $1 and session_index = 1", [group]);
  await page.goto(`/admin/lessons?date=${started}&class=${past.id}`);
  const panel = page.getByRole("dialog", { name: /^ผู้เรียนในคาบ/ });
  await expect(panel.locator('a[href="tel:0811120002"]')).toBeVisible();
  await Promise.all([page.waitForURL(/status=day-marked/), panel.getByRole("button", { name: "ขาด: คู่เรียน ทดสอบ" }).click()]);
  const friend = panel.locator("li").filter({ hasText: "คู่เรียน ทดสอบ" });
  await Promise.all([page.waitForURL(/status=day-makeup-granted/), friend.getByRole("button", { name: "ให้สิทธิ์ชดเชย" }).click()]);
  await expect(friend).toContainText("ได้สิทธิ์ชดเชยแล้ว");
  expect([await credit(booking.friend), await balance(booking.friend)]).toEqual([1, 1]);

  const student = await (await browser.newContext()).newPage();
  await signIn(student, learner);
  await student.goto(`/member/classes?date=${extraDay}`);
  await expect(student.getByText("คาบเพิ่ม สมาชิก (คุณ)")).toBeVisible();
  await expect(student.getByText("ไม่ว่าง", { exact: true })).toBeVisible();
  // Not on the page, and not in the data sent with it either.
  expect(await student.content()).not.toContain("คู่เรียน");
  await student.context().close();
  const raw = async (user: string, viewer: string) => (await as<{ r: unknown }>(user, "select public.project_day($1::date, $2) as r", [extraDay, viewer]))[0].r;
  expect(JSON.stringify(await raw(learner.id, "student"))).not.toContain("คู่เรียน");
  expect(await raw(learner.id, "staff")).toBeNull();
  expect(await raw(learner.id, "coach")).toBeNull();
  expect(await raw(adminId, "student")).toBeNull();

  const coach = await createLogin("extra-coach");
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, coach.id]);
  await query("insert into public.lesson_coaches (club_id, full_name, user_id, status) values ($1, 'โปรดูทั้งวัน', $2, 'active')", [clubId, coach.id]);
  const pro = await (await browser.newContext()).newPage();
  await signIn(pro, coach);
  await pro.goto(`/coach?day=${extraDay}`);
  const board = pro.locator("#all-classes");
  await expect(board).toContainText("คู่เรียน ทดสอบ");
  await expect(board).toContainText("คาบเพิ่ม สมาชิก");
  await expect(board.getByRole("button")).toHaveCount(0); // not their class: names only
  await pro.context().close();
});

test("a member, a visitor and staff of another club get nothing from the new functions", async () => {
  const [seat] = await query<{ id: string }>("select id from hh69.seats where booking_id = $1 and makeup_granted_at is not null", [booking.member]);
  const create = "select hh69.create_project_class($1, now() + interval '9 days', now() + interval '9 days 1 hour', array[$2]::uuid[], 1, true) ->> 'result' as r";
  expect((await as<{ r: string }>(learner.id, create, [cohortId, booking.friend]))[0].r).toBe("forbidden");
  expect((await as<{ r: string }>(learner.id, "select hh69.grant_makeup($1, false) as r", [seat.id]))[0].r).toBe("forbidden");
  expect((await as<{ r: unknown }>(learner.id, "select public.member_home_data($1) as r", [memberId]))[0].r).toBeNull();
  expect((await as<{ r: { has_login: boolean } }>(adminId, "select public.member_home_data($1) as r", [memberId]))[0].r.has_login).toBe(true);
  const open = await query<{ n: number }>(
    `select count(*)::int as n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
      where p.proname in ('create_project_class', 'grant_makeup', 'member_home_data', 'my_project_lessons', 'seats_used', 'coach_sessions', 'project_day') and has_function_privilege('anon', p.oid, 'execute')`,
  );
  expect(open[0].n).toBe(0);

  // The same admin, with the role moved to a club that is not the member's.
  await withDb(async (db) => {
    await db.query("begin");
    const { rows } = await db.query<{ id: string }>("insert into public.clubs (name, short_name) values ('ชมรมอื่น', 'E2EX') returning id");
    await db.query("update public.user_roles set club_id = $1 where user_id = $2", [rows[0].id, adminId]);
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: adminId })]);
    await db.query("set local role authenticated");
    expect((await db.query<{ r: unknown }>("select public.member_home_data($1) as r", [memberId])).rows[0].r).toBeNull();
    await db.query("rollback");
  });
});

test("staff keep their menu on the instructor's page; a tick there counts on the member's own page", async ({ browser, page }) => {
  const coach = await createLogin("tick-coach");
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, coach.id]);
  const [{ id: coachId }] = await query<{ id: string }>(
    "insert into public.lesson_coaches (club_id, full_name, nickname, user_id, status) values ($1, 'โปรเช็กชื่อ ทดสอบ', 'โปรเช็ก', $2, 'active') returning id",
    [clubId, coach.id],
  );

  // One press gives every group of the project to this instructor.
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${cohortId}?tab=sessions`);
  await page.getByText("ผู้สอนประจำกลุ่ม").click();
  await page.getByLabel("ผู้สอนของทุกกลุ่ม").selectOption(coachId);
  await Promise.all([page.waitForURL(/status=s-coach-set/), page.getByRole("button", { name: "ใช้กับทุกกลุ่ม" }).click()]);
  expect(await query("select distinct coach_id from hh69.rounds where cohort_id = $1", [cohortId])).toEqual([{ coach_id: coachId }]);

  // The member's next class is about to start.
  const [next] = await query<{ day: string; id: string }>(
    `update hh69.sessions set starts_at = now() + interval '10 minutes', ends_at = now() + interval '70 minutes'
      where id = (select s.id from hh69.sessions s join hh69.seats st on st.session_id = s.id and st.status = 'booked'
                   where st.booking_id = $1 and s.round_id = $2 and s.status = 'scheduled' and s.starts_at > now() order by s.starts_at limit 1)
      returning id, to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day`,
    [booking.member, group],
  );
  const seatStatus = async (id: string) => (await query<{ status: string }>("select status from hh69.seats where session_id = $1 and booking_id = $2 and status <> 'cancelled'", [next.id, id]))[0]?.status;

  const student = await (await browser.newContext()).newPage();
  await signIn(student, learner);
  const attended = async () => {
    await student.goto("/member");
    const text = await student.locator("#project-lessons").getByText(/เรียนแล้ว \d+ จาก \d+ ครั้ง/).textContent();
    return Number(text?.match(/เรียนแล้ว (\d+)/)?.[1]);
  };
  const before = await attended();
  await expect(student.getByRole("link", { name: /^กลับหน้า(ผู้สอน|เจ้าหน้าที่)/ })).toHaveCount(0); // an ordinary member has nowhere else to go

  // The instructor: no staff menu, their own class marked, one tap.
  const pro = await (await browser.newContext()).newPage();
  await signIn(pro, coach);
  await pro.goto(`/coach?day=${next.day}`);
  await expect(pro.getByRole("link", { name: "รายชื่อสมาชิก" })).toHaveCount(0);
  const board = pro.locator("#all-classes");
  await expect(board).toContainText("คาบของฉัน");
  await board.getByRole("button", { name: "มา: คาบเพิ่ม สมาชิก" }).click();
  await expect(pro.getByText("บันทึกการเช็คชื่อแล้ว")).toBeVisible();
  await expect(board.getByRole("button", { name: "มา: คาบเพิ่ม สมาชิก" })).toHaveAttribute("aria-pressed", "true");
  expect(await seatStatus(booking.member)).toBe("attended");
  await pro.context().close();
  expect(await attended()).toBe(before + 1);

  // Staff on the same page: the menu stays, on the right item, and they can correct any class.
  await page.getByRole("link", { name: "มุมมองผู้สอน" }).click();
  await expect(page).toHaveURL(/\/coach/);
  await expect(page.getByRole("link", { name: "รายชื่อสมาชิก" })).toBeVisible();
  await expect(page.getByRole("link", { name: "มุมมองผู้สอน" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toHaveCount(1);
  await page.goto(`/coach?day=${next.day}`);
  // The later one: staff may tick every class of the day, and this member also had one two hours ago.
  await page.locator("#all-classes").getByRole("button", { name: "ขาด: คาบเพิ่ม สมาชิก" }).last().click();
  await expect(page.getByText("บันทึกการเช็คชื่อแล้ว")).toBeVisible();
  expect(await seatStatus(booking.member)).toBe("absent");
  expect(await attended()).toBe(before);
  await student.context().close();
});
