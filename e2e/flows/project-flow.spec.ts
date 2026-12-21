import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * One source of data: an application takes its seats and finds its member by employee code, the
 * sessions follow the group, staff move or swap learners, the member sees their own classes, and
 * next year's project starts from this one. Local database only (see e2e/support/local-env.ts).
 */

const SLUG = "e2e-flow";
const TITLE = "E2E โครงการไหลเอง";
const SESSIONS = 4;

let admin: { email: string; password: string };
let adminId: string;
let clubId: string;
let cohortId: string;
let groupA: string; // 2 seats
let groupB: string; // 2 seats
let learner: { email: string; id: string; password: string };
let learnerMember: string;
const booking: Record<string, string> = {};

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => (await db.query(sql, params)).rows as T[]);

/** Runs one statement as the signed-in test admin, the way the app's session does. */
const asAdmin = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: adminId })]);
    await db.query("set local role authenticated");
    const { rows } = await db.query(sql, params);
    await db.query("commit");
    return rows as T[];
  });

async function apply(roundId: string, person: { code: string; first: string; last: string; phone: string }, cohort = cohortId) {
  const [row] = await query<{ booking_id: string }>("select booking_id from hh69.book_rounds($1, array[$2]::uuid[], $3::jsonb, 1)", [
    cohort,
    roundId,
    JSON.stringify({ emp_id: person.code, first_name: person.first, last_name: person.last, phone: person.phone }),
  ]);
  return row.booking_id;
}

const seatsOf = (bookingId: string) =>
  query<{ round_id: string; session_index: number; status: string }>(
    "select s.round_id, s.session_index::int, st.status from hh69.seats st join hh69.sessions s on s.id = st.session_id where st.booking_id = $1 and st.status <> 'cancelled' order by s.starts_at",
    [bookingId],
  );
const linksOf = (bookingId: string) =>
  query<{ member_id: string; method: string; status: string }>("select member_id, method, status from public.lesson_applicant_links where booking_id = $1", [bookingId]);

const chip = (page: Page, bookingId: string) => page.locator(`[data-learner="${bookingId}"]`);
/** Drags as a hand does: the name is moving before the page scrolls. `dragTo` scrolls between the press and the first move, so the browser picks up whoever slid under the pointer. */
async function drag(page: Page, from: Locator, to: Locator) {
  await from.hover();
  const box = (await from.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2, { steps: 3 });
  await expect(from).toHaveAttribute("aria-pressed", "true");
  await to.hover();
  await to.hover(); // the browser sends "dragover" from the second move on
  await page.mouse.up();
}
const noticesOf = (memberId: string) =>
  query<{ body: string; subject: string }>(
    "select subject, body from public.member_notifications where member_id = $1 and notification_type = 'lesson_update' order by created_at desc",
    [memberId],
  );

async function addGroup(days: number, cohort = cohortId) {
  const [row] = await query<{ id: string }>(
    `insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, weekdays)
     values ($1, ((now() at time zone 'Asia/Bangkok')::date + $2::int + time '17:00') at time zone 'Asia/Bangkok',
             ((now() at time zone 'Asia/Bangkok')::date + $2::int + time '18:00') at time zone 'Asia/Bangkok', 'โปรไหล', 'สนามทดสอบ', 2,
             array[extract(dow from (now() at time zone 'Asia/Bangkok')::date + $2::int)::smallint]) returning id`,
    [cohort, days],
  );
  return row.id;
}

async function addCohort(slug: string, isTest = false) {
  const [row] = await query<{ id: string }>(
    "insert into hh69.cohorts (club_id, title, slug, session_count, is_published, is_test, mode, require_nickname, require_member_no, require_line_id) values ($1, $2, $3, $4, true, $5, 'open', false, false, false) returning id",
    [clubId, TITLE, slug, SESSIONS, isTest],
  );
  return row.id;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(email);
  await page.locator('form input[name="password"]').fill(password);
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
  learner = await createLogin("learner");
  [{ id: learnerMember }] = await query<{ id: string }>(
    `insert into public.members (club_id, user_id, full_name, first_name, last_name, phone, employee_code, email, status, applicant_type)
     values ($1, $2, 'ไหลเอง สมาชิกเดิม', 'ไหลเอง', 'สมาชิกเดิม', '0811110001', '770001', $3, 'active', 'staff') returning id`,
    [clubId, learner.id, learner.email],
  );
  await query("insert into public.profiles (id, display_name, phone) values ($1, 'ไหลเอง สมาชิกเดิม', '0811110001') on conflict (id) do nothing", [learner.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, learner.id]);
  cohortId = await addCohort(SLUG);
  groupA = await addGroup(3);
  groupB = await addGroup(5);
  booking.first = await apply(groupA, { code: "770010", first: "คนแรก", last: "ทดสอบ", phone: "0811110010" });
});

test("the calendar points staff at a project without classes; one press seats its learners", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await page.goto("/admin/lessons");
  const notice = page.getByRole("region", { name: "โครงการที่ยังไม่จัดตาราง" });
  await expect(notice).toContainText("1 คนที่ยังไม่มีคาบเรียน");
  await notice.getByRole("link", { name: "ไปจัดตาราง" }).click();
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);
  expect(await seatsOf(booking.first)).toHaveLength(SESSIONS);
  await page.goto("/admin/lessons");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("a member who applies again is linked by employee code (new phone) and seated at once", async ({ page }) => {
  booking.member = await apply(groupA, { code: "770001", first: "ไหลเอง", last: "สมาชิกเดิม", phone: "0899999999" });
  expect(await linksOf(booking.member)).toEqual([{ member_id: learnerMember, method: "auto", status: "linked" }]);
  expect(await seatsOf(booking.member)).toHaveLength(SESSIONS);
  const events = await query<{ total: number }>("select sum(delta_sessions)::int as total from public.lesson_entitlement_events where applicant_booking_id = $1", [booking.member]);
  expect(events[0].total).toBe(0); // granted 4, booked 4

  await signIn(page, learner.email, learner.password);
  await page.goto("/member");
  const section = page.locator("#project-lessons");
  await expect(section).toContainText(TITLE);
  await expect(section).toContainText("17:00–18:00");
  await expect(section).toContainText("สนามทดสอบ");
  await section.getByText(`ดูทั้งหมด ${SESSIONS} คาบ`).click();
  await expect(section.getByRole("listitem").filter({ hasText: "ครั้งที่ 4" })).toHaveCount(2); // the project's item and the class itself

  // The same data goes into the next application form.
  await page.goto(`/enroll/${SLUG}`);
  await page.getByRole("button", { name: "ใช้ข้อมูลสมาชิกของฉัน" }).click();
  await expect(page.locator('input[name="emp_id"]')).toHaveValue("770001");
  await expect(page.locator('input[name="first_name"]')).toHaveValue("ไหลเอง");
});

test("same code but another name waits for staff; a test project never reaches members", async () => {
  booking.wrong = await apply(groupB, { code: "770001", first: "พิมพ์ผิด", last: "คนละคน", phone: "0811110030" }).catch(() => "");
  // One application per code in a project, so the mistyped one comes in another project.
  expect(booking.wrong).toBe("");
  const other = await addCohort("e2e-flow-other");
  const wrong = await apply(await addGroup(6, other), { code: "770001", first: "พิมพ์ผิด", last: "คนละคน", phone: "0811110030" }, other);
  expect(await linksOf(wrong)).toEqual([{ member_id: learnerMember, method: "staff_confirmed", status: "suggested" }]);
  const trial = await addCohort("e2e-flow-trial", true);
  const tried = await apply(await addGroup(6, trial), { code: "770001", first: "ไหลเอง", last: "สมาชิกเดิม", phone: "0811110001" }, trial);
  expect(await linksOf(tried)).toEqual([]);
});

test("a member sees only their own classes", async () => {
  const rows = await withDb(async (db) => {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: learner.id })]);
    await db.query("set local role authenticated");
    const own = (await db.query<{ booking_id: string }>("select distinct booking_id from public.my_project_lessons()")).rows;
    const staffOnly = [
      (await db.query("select * from hh69.applicant_members($1)", [cohortId])).rowCount,
      (await db.query("select * from hh69.schedule_status($1)", [clubId])).rowCount,
      (await db.query<{ r: string }>("select hh69.move_booking($1, $2) as r", [booking.first, groupB])).rows[0].r,
    ];
    await db.query("rollback");
    return { own, staffOnly };
  });
  expect(rows).toEqual({ own: [{ booking_id: booking.member }], staffOnly: [0, 0, "forbidden"] });
});

test("staff swap two learners, and the group list shows who is a member", async ({ page }) => {
  booking.second = await apply(groupB, { code: "770020", first: "คนที่สอง", last: "ทดสอบ", phone: "0811110020" });
  await signIn(page, admin.email, admin.password);
  await page.goto(`/admin/enroll/${cohortId}?tab=rounds`);
  const cellA = page.locator(`#board-${groupA}`);
  await expect(cellA).toContainText("ไหลเอง สมาชิกเดิม");
  await expect(cellA.locator("[data-learner]", { hasText: "คนแรก" })).toContainText("ยังไม่สมัครสมาชิก");

  // Drag one name onto the other: nothing is saved until the window is confirmed. The second name
  // sits at the lower edge of the screen, where the "picked" bar once covered it during the drag.
  await drag(page, chip(page, booking.first), chip(page, booking.second));
  const confirm = page.getByRole("dialog", { name: "สลับสองคนนี้?" });
  await expect(confirm).toContainText("คนแรก ทดสอบ");
  await expect(confirm).toContainText("คนที่สอง ทดสอบ");
  await expect(confirm.getByText(/เริ่มเรียนกลุ่มใหม่ .+ 17:00 น\./)).toHaveCount(2);
  await confirm.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(cellA.locator("[data-learner]", { hasText: "คนแรก" })).toHaveCount(1);
  await drag(page, chip(page, booking.first), chip(page, booking.second));
  await Promise.all([page.waitForURL(/status=booking-swapped/), confirm.getByRole("button", { name: "ยืนยันสลับ" }).click()]);
  await expect(confirm).toBeHidden();
  await expect(cellA.locator("[data-learner]", { hasText: "คนที่สอง" })).toHaveCount(1);

  expect(new Set((await seatsOf(booking.first)).map((seat) => seat.round_id))).toEqual(new Set([groupB]));
  expect(new Set((await seatsOf(booking.second)).map((seat) => seat.round_id))).toEqual(new Set([groupA]));
  expect(await seatsOf(booking.first)).toHaveLength(SESSIONS);
  expect(await seatsOf(booking.second)).toHaveLength(SESSIONS);
  const booked = await query<{ booked: number; id: string }>("select id, booked::int from hh69.rounds where cohort_id = $1 order by starts_at", [cohortId]);
  expect(booked.map((row) => row.booked)).toEqual([2, 1]);

  // Three people are in the two groups; only the one with a member login can be told in the app.
  await expect(page.getByText("แจ้งเตือนในแอปแล้ว 1 จาก 3 คนที่เกี่ยวข้อง อีก 2 คนยังไม่ได้จับคู่กับบัญชีสมาชิก")).toBeVisible();
  const [told, ...rest] = await noticesOf(learnerMember);
  expect(rest).toEqual([]);
  expect(told.subject).toBe(`คู่เรียนเปลี่ยน: ${TITLE}`);
  expect(told.body).not.toMatch(/คนแรก|คนที่สอง/);
});

test("a member who is swapped reads the new day and time in the app", async ({ page }) => {
  // The touch way: tap the first name, then the second.
  const swap = async (one: string, other: string) => {
    await page.goto(`/admin/enroll/${cohortId}?tab=rounds`);
    await chip(page, one).click();
    await expect(page.locator("[data-board-picked]")).toBeVisible();
    await chip(page, other).click();
    await Promise.all([page.waitForURL(/status=booking-swapped/), page.getByRole("button", { name: "ยืนยันสลับ" }).click()]);
  };
  await signIn(page, admin.email, admin.password);
  await swap(booking.member, booking.first);
  const [latest] = await noticesOf(learnerMember);
  const [{ day, next }] = await query<{ day: number; next: number }>(
    `select extract(dow from r.starts_at at time zone 'Asia/Bangkok')::int as day,
            (select extract(day from min(s.starts_at) at time zone 'Asia/Bangkok')::int from hh69.sessions s where s.round_id = r.id and s.starts_at > now()) as next
       from hh69.rounds r where r.id = $1`,
    [groupB],
  );
  expect(latest.subject).toBe(`เปลี่ยนกลุ่มเรียน: ${TITLE}`);
  expect(latest.body).toContain(`ทุกวัน${["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"][day]} 17:00–18:00 น. ที่ สนามทดสอบ ผู้สอน โปรไหล ครั้งถัดไป ${next} `);
  expect(latest.body).not.toMatch(/คนแรก|คนที่สอง/);
  await swap(booking.first, booking.member); // back to where the next tests expect them

  await page.context().clearCookies();
  await signIn(page, learner.email, learner.password);
  await page.goto("/member");
  await expect(page.locator("#inbox")).toContainText(`เปลี่ยนกลุ่มเรียน: ${TITLE}`);
  await expect(page.locator("#inbox")).toContainText(`คู่เรียนเปลี่ยน: ${TITLE}`);
});

test("moving a learner of a test project tells nobody", async ({ page }) => {
  const trial = await addCohort("e2e-flow-trial-move", true);
  const [from, to] = [await addGroup(6, trial), await addGroup(4, trial)];
  await apply(from, { code: "770050", first: "คนลอง", last: "ทดสอบ", phone: "0811110050" }, trial);
  const before = await query<{ n: number }>("select count(*)::int as n from public.member_notifications");
  await signIn(page, admin.email, admin.password);
  await page.goto(`/admin/enroll/${trial}?tab=rounds`);
  // Into an empty place of the other group.
  await drag(page, page.locator("[data-learner]", { hasText: "คนลอง" }), page.locator(`#board-${to}`).getByRole("button", { name: /ว่าง/ }));
  await Promise.all([page.waitForURL(/status=booking-moved(&|#|$)/), page.getByRole("button", { name: "ยืนยันย้าย" }).click()]);
  await expect(page.locator(`#board-${to} [data-learner]`)).toHaveCount(1);
  expect(await query<{ n: number }>("select count(*)::int as n from public.member_notifications")).toEqual(before);
});

test("saving a group moves its coming classes; nobody is seated twice", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await page.goto(`/admin/enroll/${cohortId}?tab=rounds`);
  const row = page.locator(`#round-${groupB}`);
  await row.getByText("แก้ไข", { exact: true }).click();
  await pickTime(row, "เวลาเริ่ม", "18:30");
  await pickTime(row, "เวลาเลิก", "19:30");
  await Promise.all([page.waitForURL(/status=round-saved/), row.getByRole("button", { name: "บันทึกกลุ่มเรียน" }).click()]);
  const times = await query<{ at: string; n: number }>(
    "select to_char(starts_at at time zone 'Asia/Bangkok', 'HH24:MI') as at, count(*)::int as n from hh69.sessions where round_id = $1 group by 1",
    [groupB],
  );
  expect(times).toEqual([{ at: "18:30", n: SESSIONS }]);
  expect(await seatsOf(booking.first)).toHaveLength(SESSIONS);
});

test("attended classes survive a move, a full group refuses, and a cancelled application frees its seats", async () => {
  // Pretend group A's first class was yesterday and the member came.
  await query("update hh69.sessions set starts_at = now() - interval '1 day', ends_at = now() - interval '23 hours' where round_id = $1 and session_index = 1", [groupA]);
  await query("update hh69.seats set status = 'attended' where booking_id = $1 and session_id = (select id from hh69.sessions where round_id = $2 and session_index = 1) and status = 'booked'", [booking.member, groupA]);

  expect((await asAdmin<{ r: string }>("select hh69.move_booking($1, $2) as r", [booking.member, groupB]))[0].r).toBe("moved");
  const moved = await seatsOf(booking.member);
  // One attended in the old group, and only the three classes of credit left in the new one.
  expect(moved.filter((seat) => seat.status === "attended")).toEqual([{ round_id: groupA, session_index: 1, status: "attended" }]);
  expect(moved.filter((seat) => seat.round_id === groupB)).toHaveLength(SESSIONS - 1);

  expect((await asAdmin<{ r: string }>("select hh69.move_booking($1, $2) as r", [booking.second, groupB]))[0].r).toBe("group-full");

  await asAdmin("select hh69.cancel_booking($1, 'ทดสอบ')", [booking.first]);
  expect(await seatsOf(booking.first)).toEqual([]);
  // The freed place is taken by the next applicant, seats included.
  booking.late = await apply(groupB, { code: "770040", first: "มาทีหลัง", last: "ทดสอบ", phone: "0811110040" });
  expect((await seatsOf(booking.late)).length).toBe(SESSIONS);
});

test("a shorter course drops only classes nobody attended; a longer one adds them back", async ({ page }) => {
  const total = async () => (await query<{ n: number }>("select count(*)::int as n from hh69.sessions where round_id = $1", [groupB]))[0].n;
  await signIn(page, admin.email, admin.password);
  for (const count of [3, 5]) {
    await page.goto(`/admin/enroll/${cohortId}?tab=settings`);
    await page.locator('input[name="sessionCount"]').fill(String(count));
    await Promise.all([page.waitForURL(/status=cohort-saved/), page.getByRole("button", { name: /^บันทึก/ }).first().click()]);
    expect(await total()).toBe(count);
    expect(await seatsOf(booking.late)).toHaveLength(count);
    const [{ left }] = await query<{ left: number }>("select remaining::int as left from hh69.booking_credits where booking_id = $1", [booking.late]);
    expect(left).toBe(0);
    const [{ total: balance }] = await query<{ total: number }>("select sum(delta_sessions)::int as total from public.lesson_entitlement_events where applicant_booking_id = $1", [booking.late]);
    expect(balance).toBe(0);
  }
});

test("next year's project: same groups, new dates, classes ready", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await page.goto(`/admin/enroll/${cohortId}`);
  const [{ target }] = await query<{ target: string }>(
    "select to_char((min(starts_at) at time zone 'Asia/Bangkok')::date + 70, 'YYYY-MM-DD') as target from hh69.rounds where cohort_id = $1",
    [cohortId],
  );
  await page.getByRole("button", { name: "ทำสำเนา" }).first().click();
  const dialog = page.getByRole("dialog", { name: "ทำสำเนาโครงการ" });
  await dialog.locator('input[name="kind"][value="copy"]').check();
  await dialog.locator('input[name="slug"]').fill("e2e-flow-next");
  await pickDate(dialog, "วันเรียนครั้งแรกของโครงการใหม่", target);
  await Promise.all([page.waitForURL(/status=cohort-duplicated/), dialog.getByRole("button", { exact: true, name: "ทำสำเนา" }).click()]);

  const [copy] = await query<{ first: string; published: boolean; sessions: number; weekdays_kept: boolean }>(
    `select to_char(min(r.starts_at) at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as first, bool_or(c.is_published) as published,
            (select count(*)::int from hh69.sessions s where s.cohort_id = c.id) as sessions,
            bool_and(extract(dow from r.starts_at at time zone 'Asia/Bangkok')::smallint = any (r.weekdays)) as weekdays_kept
       from hh69.cohorts c join hh69.rounds r on r.cohort_id = c.id where c.slug = 'e2e-flow-next' group by c.id`,
  );
  expect(copy).toEqual({ first: target, published: false, sessions: 10, weekdays_kept: true });
});

test.afterAll(async () => {
  await withDb(cleanup);
});
