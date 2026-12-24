import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, seedPairs, withDb } from "../support/local-db";

/**
 * ค่าสอน: อนุมัติและบันทึกการจ่าย. Once a month is over, a club admin (or committee) approves each
 * instructor's figures; finance records the day it was paid, once, so nothing is paid twice. A
 * class added after approval asks for a new approval. The instructor sees their months on /coach.
 * Local database only.
 */

let admin: { email: string; password: string };
let finance: { email: string; id: string; password: string };
let pro: { email: string; id: string; password: string };
let coachId: string;
let month: string;
let roundId: string;

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

/** A 90-minute class of group A on day `day` of last month (Bangkok), 09:00. */
const lastMonthClass = (index: number, day: number) =>
  query(
    `insert into hh69.sessions (cohort_id, round_id, session_index, starts_at, ends_at, coach_id)
     select cohort_id, id, $2,
            ((date_trunc('month', now() at time zone 'Asia/Bangkok') - interval '1 month') + ($3 - 1) * interval '1 day' + interval '9 hours') at time zone 'Asia/Bangkok',
            ((date_trunc('month', now() at time zone 'Asia/Bangkok') - interval '1 month') + ($3 - 1) * interval '1 day' + interval '10 hours 30 minutes') at time zone 'Asia/Bangkok',
            $4
       from hh69.rounds where id = $1`,
    [roundId, index, day, coachId],
  );

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    pro = await createLogin("pay-pro");
    finance = await createLogin("pay-finance");
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'finance_officer')", [clubId, finance.id]);
    const memberId = (
      await db.query<{ id: string }>(
        `insert into public.members (club_id, user_id, full_name, nickname, email, status, member_type_id)
         values ($1, $2, 'โปร ค่าสอน', 'โปรค่าสอน', $3, 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
        [clubId, pro.id, pro.email],
      )
    ).rows[0].id;
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, pro.id]);
    coachId = (
      await db.query<{ id: string }>(
        "insert into public.lesson_coaches (club_id, full_name, nickname, user_id, member_id) values ($1, 'โปร ค่าสอน', 'โปรค่าสอน', $2, $3) returning id",
        [clubId, pro.id, memberId],
      )
    ).rows[0].id;
    await db.query("insert into public.lesson_coach_pay (coach_id, club_id, hourly_rate) values ($1, $2, 400)", [coachId, clubId]);
    roundId = (await seedPairs(db, clubId, coachId)).groupA;
    month = (await db.query<{ month: string }>("select to_char(date_trunc('month', now() at time zone 'Asia/Bangkok') - interval '1 month', 'YYYY-MM') as month")).rows[0].month;
  });
  await lastMonthClass(1, 5);
  await lastMonthClass(2, 12);
});

test.afterAll(async () => {
  await withDb(cleanup);
});

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

const run = () => query<{ amount: string; classes: number; paid_on: string | null }>("select amount::text, classes, paid_on::text from public.lesson_coach_pay_runs where coach_id = $1", [coachId]);

test("staff approve a finished month, a late class asks for a new approval, and finance pays it once", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, admin);

  // This month is not over: nothing to approve.
  await page.goto("/admin/reports/pay");
  await expect(page.locator(`li[data-pay="${coachId}"]`)).toHaveCount(1);
  await expect(page.locator(`li[data-pay="${coachId}"]`).getByRole("button", { name: "อนุมัติ" })).toHaveCount(0);

  await page.goto(`/admin/reports/pay?month=${month}`);
  const row = page.locator(`li[data-pay="${coachId}"]`);
  await expect(row).toContainText("รออนุมัติ");
  await expect(row).toContainText("2 คาบ");
  await expect(row).toContainText("1,200 บาท");
  await row.getByRole("button", { exact: true, name: "อนุมัติ" }).click();
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "อนุมัติ" }).click();
  await expect(page.getByText("อนุมัติค่าสอนแล้ว").first()).toBeVisible();
  await expect(row).toContainText("อนุมัติแล้ว รอจ่าย");
  expect(await run()).toEqual([{ amount: "1200.00", classes: 2, paid_on: null }]);

  // A class of that month marked late: the approved figure stays, the page asks for a new approval.
  await lastMonthClass(3, 19);
  await page.reload();
  await expect(row).toContainText("ตัวเลขเปลี่ยนหลังอนุมัติ");
  await expect(row).toContainText("1,800 บาท");
  expect((await run())[0].amount).toBe("1200.00");
  await row.getByRole("button", { exact: true, name: "อนุมัติใหม่" }).click();
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "อนุมัติ" }).click();
  await expect(page.getByText("อนุมัติใหม่ด้วยตัวเลขล่าสุดแล้ว").first()).toBeVisible();
  expect(await run()).toEqual([{ amount: "1800.00", classes: 3, paid_on: null }]);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/pay-approved-375.png` });

  // Finance: can record the payment, cannot approve.
  await signIn(page, finance);
  await page.goto(`/admin/reports/pay?month=${month}`);
  await expect(row.getByRole("button", { name: /อนุมัติ/ })).toHaveCount(0);
  await row.locator('input[name="note"]').fill("โอนเข้าบัญชี");
  await row.getByRole("button", { name: "บันทึกว่าจ่ายแล้ว" }).click();
  await expect(page.getByText("บันทึกว่าจ่ายแล้ว").first()).toBeVisible();
  await expect(row).toContainText("จ่ายแล้ว");
  await expect(row).toContainText("โอนเข้าบัญชี");
  await expect(row.getByRole("button", { name: "บันทึกว่าจ่ายแล้ว" })).toHaveCount(0);
  await expect(page.locator("[data-pay-totals]")).toContainText("จ่ายแล้ว 1,800 บาท");
  expect((await run())[0].paid_on).not.toBeNull();
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/pay-paid-375.png` });

  // Paying twice is refused by the database too, and another class does not reopen a paid month.
  const twice = await query<{ answer: string }>(
    `select set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true),
            public.mark_coach_pay_paid($2, ($3 || '-01')::date, current_date, null) as answer`,
    [finance.id, coachId, month],
  );
  expect(twice[0].answer).toBe("already-paid");
  await lastMonthClass(4, 26);
  await page.reload();
  await expect(row).toContainText("จ่ายแล้ว");
  expect((await run())[0].amount).toBe("1800.00");
});

test("the instructor sees the month as paid, and a club admin can take a wrong mark back", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await page.goto("/coach#hours");
  const mine = page.locator(`li[data-pay-run="${month}"]`);
  await expect(mine).toContainText("1,800 บาท");
  await expect(mine).toContainText("จ่ายแล้ว");

  await signIn(page, admin);
  await page.goto(`/admin/reports/pay?month=${month}`);
  const row = page.locator(`li[data-pay="${coachId}"]`);
  await row.getByRole("button", { name: "ยกเลิกบันทึกการจ่าย" }).click();
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "ยกเลิกบันทึกการจ่าย" }).click();
  await expect(page.getByText("ยกเลิกบันทึกการจ่ายแล้ว").first()).toBeVisible();
  // Back to approved-and-waiting, and the late fourth class now shows as a change.
  await expect(row).toContainText("ตัวเลขเปลี่ยนหลังอนุมัติ");
  expect((await run())[0].paid_on).toBeNull();
  const audit = await query<{ action: string }>("select action from public.audit_logs where entity_id = $1 and action like 'coach_pay.%' order by created_at", [coachId]);
  expect(audit.map((item) => item.action)).toEqual(["coach_pay.approved", "coach_pay.approved", "coach_pay.paid", "coach_pay.unpaid"]);
});
