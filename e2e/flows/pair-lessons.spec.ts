import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, PAIRS, seedPairs, withDb } from "../support/local-db";
import { pickTime } from "../support/pickers";

/**
 * Pair lessons (hh69): staff generate the schedule → the instructor checks learners in from the
 * coach portal → staff cancel a seat (credit back) and refill it from another group → staff open a
 * make-up session → a member who teaches is confirmed as an instructor on the same login.
 * Local database only (see e2e/support/local-env.ts).
 */

let admin: { email: string; password: string };
let coach: { email: string; id: string; password: string };
let clubId: string;
let ids: Awaited<ReturnType<typeof seedPairs>>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    coach = await createLogin("coach");
    await db.query("insert into public.profiles (id, display_name) values ($1, 'โปรเทส')", [coach.id]);
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, coach.id]);
    const coachId = (
      await db.query<{ id: string }>("insert into public.lesson_coaches (club_id, full_name, nickname, user_id) values ($1, 'โปร ทดสอบ', 'โปรเทส', $2) returning id", [clubId, coach.id])
    ).rows[0].id;
    ids = await seedPairs(db, clubId, coachId);
  });
});

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(email);
  await page.locator('form input[name="password"]').fill(password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
}

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => (await db.query(sql, params)).rows as T[]);

/** Sessions tab of the pair cohort, on the Bangkok week of `startsAt`. */
async function openWeek(page: Page, startsAt: string) {
  const [{ monday }] = await query<{ monday: string }>(
    "select to_char(date_trunc('week', ($1::timestamptz at time zone 'Asia/Bangkok')), 'YYYY-MM-DD') as monday",
    [startsAt],
  );
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions&week=${monday}`);
}

test("staff generate the schedule: every learner is seated in their group's sessions", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions`);
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);

  const [counts] = await query<{ seats: number; sessions: number }>(
    "select (select count(*)::int from hh69.sessions where cohort_id = $1) as sessions, (select count(*)::int from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.cohort_id = $1) as seats",
    [ids.cohortId],
  );
  // 2 groups × 4 sessions; group A has 2 learners, group B 1.
  expect(counts).toEqual({ seats: 4 * 2 + 4 * 1, sessions: 8 });
});

test("the lesson calendar names the learners, and a class opens its list without leaving the calendar", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  const [first] = await query<{ day: string; id: string }>(
    "select id, to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day from hh69.sessions where round_id = $1 order by starts_at limit 1",
    [ids.groupA],
  );
  await page.goto(`/admin/lessons?date=${first.day}`);
  // The week grid and the phone list are both in the page; only one is visible at this width.
  const entry = page.locator(`a[href*="class=${first.id}"]:visible`);
  await expect(entry).toContainText("เอหนึ่ง");
  // First of four classes, both places taken: green.
  await expect(entry).toContainText("1/4");
  await expect(entry).not.toContainText("ว่าง");
  await expect(entry).toHaveClass(/bg-success-bg/);
  await expect(page.getByText("ยังไม่มีรอบเรียนในช่วงนี้")).toHaveCount(0);
  await entry.click();
  await expect(page).toHaveURL(new RegExp(`/admin/lessons\\?.*class=${first.id}`));
  const panel = page.getByRole("dialog", { name: /^ผู้เรียนในคาบ/ });
  await expect(panel).toContainText("ผู้เรียน 2/2 คน");
  await expect(panel).toContainText("เอหนึ่ง");
  await expect(panel).toContainText(PAIRS.cohortTitle);
  await panel.getByRole("link", { name: "ปิดแผง" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/admin/lessons`));

  // Data that changes while the page is open shows up without a reload, in the cell and in the open
  // class; someone who typed "-" for a nickname goes by the first name.
  const [person] = await query<{ first_name: string; id: string; nickname: string | null }>(
    "select b.id, b.first_name, b.nickname from hh69.bookings b join hh69.seats st on st.booking_id = b.id where st.session_id = $1 and st.status <> 'cancelled' order by b.first_name limit 1",
    [first.id],
  );
  const refresh = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // same as the 15-second timer
  const rename = (nickname: string | null) => query("update hh69.bookings set nickname = $2 where id = $1", [person.id, nickname]);
  await rename("ชื่อใหม่");
  await refresh();
  await expect(entry).toContainText(`${person.first_name} (ชื่อใหม่)`);
  await entry.click();
  await expect(panel).toContainText("(ชื่อใหม่)");
  await rename("-");
  await refresh();
  await expect(panel).not.toContainText("(ชื่อใหม่)");
  await expect(panel).not.toContainText("(-)");
  await panel.getByRole("link", { name: "ปิดแผง" }).click();
  await expect(panel).toHaveCount(0);
  await expect(entry).toContainText(person.first_name);
  await expect(entry).not.toContainText("(");
  await expect(entry).not.toContainText("-,");
  await rename(person.nickname);

  // Someone drops out: the place shows, in the colour of a class that is not full.
  const seat = (status: string) => query("update hh69.seats set status = $3 where session_id = $1 and booking_id = $2", [first.id, person.id, status]);
  await seat("cancelled");
  await refresh();
  await expect(entry).toContainText("ว่าง 1");
  await expect(entry).toContainText("1/4"); // behind the one who is still in it
  await expect(entry).not.toHaveClass(/bg-success-bg/);
  await seat("booked");

  // The way to the project's own page is still there.
  await entry.click();
  await panel.getByRole("link", { name: /ในหน้าโครงการ$/ }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/enroll/${ids.cohortId}\\?tab=sessions&week=`));
  await expect(page.locator(`#session-${first.id}`)).toBeVisible();
});

test("the instructor checks learners in from the coach portal", async ({ page }) => {
  await signIn(page, coach.email, coach.password);
  await expect(page).toHaveURL(/\/coach/);
  // Their own calendar: each learner with the class of the course they are at; the class opens beside it.
  const calendar = page.locator("#calendar");
  await expect(calendar).toContainText("เอหนึ่ง");
  const [first] = await query<{ id: string }>("select id from hh69.sessions where round_id = $1 and session_index = 1", [ids.groupA]);
  await calendar.locator(`a[href*="class=${first.id}"]:visible`).click();
  const panel = page.getByRole("dialog", { name: /^ผู้เรียนในคาบ/ });
  await expect(panel.locator("li").filter({ hasText: "เอหนึ่ง" })).toContainText(/1\/\d+/);
  await expect(panel.locator('a[href^="tel:"]')).toHaveCount(2);

  const rowOf = (name: string) => panel.locator("li").filter({ hasText: name });
  const statusOf = async (bookingId: string) =>
    (
      await query<{ status: string }>(
        "select st.status from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.round_id = $1 and s.session_index = 1 and st.booking_id = $2",
        [ids.groupA, bookingId],
      )
    )[0]?.status;
  // The page keeps ?status= after a save, so wait for the database rather than the URL.
  await rowOf("เอหนึ่ง").getByRole("button", { name: /^มา:/ }).click();
  await expect.poll(() => statusOf(ids.a1)).toBe("attended");
  await rowOf("เอสอง").getByRole("button", { name: /^ขาด:/ }).click();
  await expect.poll(() => statusOf(ids.a2)).toBe("absent");

  const marks = await query<{ booking_id: string; status: string }>(
    "select st.booking_id, st.status from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.round_id = $1 and s.session_index = 1 order by st.booking_id",
    [ids.groupA],
  );
  expect(Object.fromEntries(marks.map((row) => [row.booking_id, row.status]))).toEqual({ [ids.a1]: "attended", [ids.a2]: "absent" });
  const events = await query<{ event_type: string }>(
    "select event_type from public.lesson_entitlement_events where applicant_booking_id = any($1::uuid[]) and event_type in ('attended', 'absent') order by event_type",
    [[ids.a1, ids.a2]],
  );
  expect(events.map((row) => row.event_type)).toEqual(["absent", "attended"]);

  // The absence gets a make-up: the next class is that learner's first, and the other's second.
  await query("update hh69.seats set makeup_granted_at = now() where session_id = $1 and booking_id = $2 and status = 'absent'", [first.id, ids.a2]);
  const [second] = await query<{ day: string; id: string }>("select id, to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day from hh69.sessions where round_id = $1 and session_index = 2", [ids.groupA]);
  for (const view of ["week", "month"]) {
    await page.goto(`/coach?view=${view}&date=${second.day}`);
    const entry = calendar.locator(`a[href*="class=${second.id}"]:visible`);
    await expect(entry).toContainText(/เอหนึ่ง[^/]*2\/4/);
    await expect(entry).toContainText(/เอสอง[^/]*1\/4/);
    for (const width of [375, 1280]) {
      await page.setViewportSize({ height: 900, width });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${view} at ${width}px`).toBeLessThanOrEqual(0);
      if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/coach-${view}-${width}.png` });
    }
  }
  // Too early to tick: the names and phone numbers only. Hours count the project's classes.
  await calendar.locator(`a[href*="class=${second.id}"]:visible`).click();
  await expect(panel.locator('a[href^="tel:"]')).toHaveCount(2);
  await expect(panel.getByRole("button", { name: /^มา:/ })).toHaveCount(0);
  await expect(page.locator("#hours")).not.toContainText("0 รอบ · สอนแล้ว 0");
  await query("update hh69.seats set makeup_granted_at = null where session_id = $1 and booking_id = $2", [first.id, ids.a2]);

  // Staff open the same calendar for this instructor, with their own menu around it.
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.context().clearCookies();
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  const [pro] = await query<{ id: string }>("select id from public.lesson_coaches where user_id = $1", [coach.id]);
  await page.goto(`/coach?coach=${pro.id}&date=${second.day}`);
  await expect(calendar.locator(`a[href*="class=${second.id}"]:visible`)).toHaveAttribute("href", new RegExp(`coach=${pro.id}`));
  await expect(page.getByRole("link", { name: "รายชื่อสมาชิก" })).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/coach-staff-1280.png` });
});

test("staff cancel a seat (credit back) and refill an open seat from another group", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);

  // A1 cannot come to group A's second session: cancel the seat, the credit comes back.
  const [second] = await query<{ id: string; starts_at: string }>("select id, starts_at::text from hh69.sessions where round_id = $1 and session_index = 2", [ids.groupA]);
  await openWeek(page, second.starts_at);
  const session = page.locator(`#session-${second.id}`);
  await session.locator("li", { hasText: "เอหนึ่ง" }).getByRole("button", { name: "ยกเลิกที่นั่ง" }).click();
  await Promise.all([page.waitForURL(/status=s-cancelled/), page.locator("dialog[open]").getByRole("button", { name: "ยกเลิกที่นั่ง" }).click()]);
  const [afterCancel] = await query<{ remaining: number }>("select remaining::int from hh69.booking_credits where booking_id = $1", [ids.a1]);
  expect(afterCancel.remaining).toBe(1);

  // Group B's first session has one learner: A1 (with that credit) takes the open seat.
  const [bFirst] = await query<{ id: string; starts_at: string }>("select id, starts_at::text from hh69.sessions where round_id = $1 and session_index = 1", [ids.groupB]);
  await openWeek(page, bFirst.starts_at);
  const open = page.locator(`#session-${bFirst.id}`);
  // The week buttons lead to the weeks around it and back.
  await page.getByRole("link", { name: "สัปดาห์ถัดไป" }).click();
  await expect(open).toHaveCount(0);
  await page.getByRole("link", { name: "สัปดาห์ก่อน" }).click();
  await expect(open).toBeVisible();
  await open.locator('select[name="bookingId"]').selectOption(ids.a1);
  await Promise.all([page.waitForURL(/status=s-booked/), open.getByRole("button", { name: "เพิ่ม" }).click()]);

  const [refill] = await query<{ source: string; status: string }>("select source, status from hh69.seats where session_id = $1 and booking_id = $2", [bFirst.id, ids.a1]);
  expect(refill).toEqual({ source: "refill", status: "booked" });
  const [afterRefill] = await query<{ remaining: number }>("select remaining::int from hh69.booking_credits where booking_id = $1", [ids.a1]);
  expect(afterRefill.remaining).toBe(0);

  await page.goto(`/admin/enroll/${ids.cohortId}?tab=credits`);
  await expect(page.getByRole("table")).toContainText("เอหนึ่ง"); // by role: only the table on screen, not the hidden ones React streams rows in
});

test("staff open a make-up session", async ({ page }) => {
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  const [{ day }] = await query<{ day: string }>("select to_char((now() at time zone 'Asia/Bangkok') + interval '3 days', 'YYYY-MM-DD') as day");
  await openWeek(page, `${day}T12:00:00+07:00`);
  // Every day has its own "คาบสำรอง" button; the form opens with that date filled in.
  const section = page.locator("section").filter({ has: page.locator(`input[name="date"][value="${day}"]`) }).last();
  await section.getByRole("button", { exact: true, name: "คาบสำรอง" }).click();
  const panel = page.getByRole("dialog", { name: /^เปิดคาบสำรอง/ });
  await pickTime(panel, "เวลาเริ่ม", "13:30");
  await Promise.all([page.waitForURL(/status=s-makeup-created/), panel.getByRole("button", { name: "เปิดคาบสำรอง" }).click()]);
  const rows = await query<{ ends: string; starts: string }>(
    `select to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') as starts, to_char(ends_at at time zone 'Asia/Bangkok', 'HH24:MI') as ends
     from hh69.sessions where cohort_id = $1 and kind = 'makeup'`,
    [ids.cohortId],
  );
  // The end follows the start by the same length (1 hour).
  expect(rows).toEqual([{ ends: "14:30", starts: `${day} 13:30` }]);
});

test("a member who teaches is confirmed as an instructor on the same login", async ({ browser, page }) => {
  const pro = await createLogin("pro");
  const [member] = await query<{ id: string }>(
    `insert into public.members (club_id, user_id, full_name, nickname, email, status, coach_request_status, coach_requested_at)
     values ($1, $2, 'โปร สมาชิก', 'โปรเอ็ม', $3, 'active', 'requested', now()) returning id`,
    [clubId, pro.id, pro.email],
  );
  await query("insert into public.profiles (id, display_name, phone) values ($1, 'โปร สมาชิก', '0811111111')", [pro.id]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, pro.id]);

  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/members/${member.id}`);
  await Promise.all([page.waitForURL(/status=coach-approved/), page.locator("#member-coach").getByRole("button", { name: "ยืนยันเป็นผู้สอน" }).click()]);

  const [granted] = await query<{ coach_rows: number; role_rows: number; status: string }>(
    `select (select count(*)::int from public.lesson_coaches where member_id = $1 and user_id = $2 and status = 'active') as coach_rows,
            (select count(*)::int from public.user_roles where user_id = $2 and role_key = 'coach') as role_rows,
            (select coach_request_status from public.members where id = $1) as status`,
    [member.id, pro.id],
  );
  expect(granted).toEqual({ coach_rows: 1, role_rows: 1, status: "approved" });

  // The instructor code is their member number from now on; staff change it in the member's edit form.
  const number = async () => (await query<{ member_code: string }>("select member_code from public.members where id = $1", [member.id]))[0].member_code;
  const first = await number();
  expect(first).toMatch(/^PEAGC-TP\/GI-\d\d$/);
  await page.goto(`/admin/members?member=${member.id}`);
  const form = page.locator("form").filter({ has: page.locator('input[name="coachCodeNo"]') });
  await expect(form.locator("legend").first()).toContainText(first);
  await expect(form.locator('input[name="memberCode"]')).toHaveCount(0);
  await form.locator('input[name="coachCodeNo"]').fill("25");
  if (process.env.E2E_SHOTS) await form.screenshot({ path: `${process.env.E2E_SHOTS}/member-edit-coach.png` });
  await form.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect(page.getByText("บันทึกการแก้ไขแล้ว")).toBeVisible();
  expect(await number()).toBe("PEAGC-TP/GI-25");
  // No code: back to an ordinary number.
  await form.locator('select[name="coachTypeId"]').selectOption("");
  await form.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect.poll(number).toMatch(/^PEAGC-\d{4}$/);

  // Same login, now with the coach portal.
  const proPage = await browser.newPage();
  await signIn(proPage, pro.email, pro.password);
  await expect(proPage).not.toHaveURL(/\/login/);
  await proPage.goto("/coach");
  await expect(proPage).toHaveURL(/\/coach/);
  await expect(proPage.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(proPage.getByText("ยังไม่ได้เชื่อมบัญชี")).toHaveCount(0);

  // To their member page and back again, on a phone (the way back was missing).
  await proPage.setViewportSize({ height: 812, width: 375 });
  await proPage.getByRole("link", { exact: true, name: "หน้าสมาชิก" }).click();
  await expect(proPage).toHaveURL(/\/member$/);
  await expect(proPage.getByRole("link", { name: "กลับหน้าผู้สอน" })).toBeVisible();
  expect(await proPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await proPage.screenshot({ path: `${process.env.E2E_SHOTS}/member-of-coach-375.png` });
  await proPage.getByRole("link", { name: "กลับหน้าผู้สอน" }).click();
  await expect(proPage).toHaveURL(/\/coach$/);
  await expect(proPage.getByRole("heading", { level: 1 })).toBeVisible();
  await proPage.close();

  // Linked by email on the instructors tab instead: no member on the instructor row, same answer here.
  await query("update public.lesson_coaches set member_id = null where user_id = $1", [pro.id]);
  await query("update public.members set coach_request_status = null where id = $1", [member.id]);
  await page.goto(`/admin/members/${member.id}`);
  await expect(page.locator("#member-coach")).toContainText("เป็นผู้สอนแล้ว");
  await expect(page.locator("#member-coach").getByRole("button")).toHaveCount(0);
});
