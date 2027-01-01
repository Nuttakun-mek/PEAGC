import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, ensureClub, seedPairs, withDb } from "../support/local-db";

/**
 * "แนวโน้ม 12 สัปดาห์" on the reports page: attendance, learners' stars and hours taught, week by
 * week, each with a readout and a table. Local database only.
 */

let admin: { email: string; password: string };

/** The newest week's column sits inside its chart's box (not scrolled away to the right). */
async function newestWeekInView(page: Page) {
  for (const id of ["trend-attendance", "trend-stars", "trend-hours"]) {
    const figure = page.locator(`[data-chart="${id}"]`);
    await figure.scrollIntoViewIfNeeded();
    const box = await figure.boundingBox();
    const newest = await figure.locator('div[role="img"]').last().boundingBox();
    expect(box && newest, id).toBeTruthy();
    expect(newest!.x + newest!.width, id).toBeLessThanOrEqual(box!.x + box!.width);
    expect(newest!.x, id).toBeGreaterThanOrEqual(box!.x);
  }
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    const ids = await seedPairs(db, clubId, null);
    // Last week (Bangkok): one 2-hour class; เอหนึ่ง came and gave 4 stars, เอสอง was absent.
    const [{ id: sessionId }] = (
      await db.query<{ id: string }>(
        `insert into hh69.sessions (cohort_id, round_id, session_index, starts_at, ends_at)
         select cohort_id, id, 1,
                (date_trunc('week', now() at time zone 'Asia/Bangkok') - interval '5 days' + interval '9 hours') at time zone 'Asia/Bangkok',
                (date_trunc('week', now() at time zone 'Asia/Bangkok') - interval '5 days' + interval '11 hours') at time zone 'Asia/Bangkok'
           from hh69.rounds where id = $1 returning id`,
        [ids.groupA],
      )
    ).rows;
    const seat = await db.query<{ id: string }>("insert into hh69.seats (session_id, booking_id, status) values ($1, $2, 'attended') returning id", [sessionId, ids.a1]);
    await db.query("insert into hh69.seats (session_id, booking_id, status) values ($1, $2, 'absent')", [sessionId, ids.a2]);
    await db.query("insert into hh69.class_ratings (seat_id, booking_id, session_id, stars) values ($1, $2, $3, 4)", [seat.rows[0].id, ids.a1, sessionId]);
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
}

test("the committee sees last week's attendance, stars and hours as charts with tables", async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto("/admin/reports");
  const trends = page.getByRole("region", { name: "แนวโน้ม 12 สัปดาห์" });
  await trends.scrollIntoViewIfNeeded();

  const attendance = trends.locator('[data-chart="trend-attendance"]');
  await expect(attendance).toContainText("มา 1 จาก 2 ที่เช็กชื่อ");
  await expect(attendance.getByRole("img", { name: /อัตรามาเรียน 50%/ })).toHaveCount(1);
  await expect(trends.locator('[data-chart="trend-stars"]')).toContainText("เฉลี่ย 4 ดาว จาก 1 คะแนน");
  await expect(trends.locator('[data-chart="trend-hours"]')).toContainText("รวม 2 ชม. 1 คาบและรอบ");

  // The readout of a week, and the same number in the table.
  const column = attendance.getByRole("img", { name: /อัตรามาเรียน 50%/ });
  await column.hover();
  await expect(column).toContainText("50%");
  await attendance.getByText("ดูเป็นตาราง").click();
  await expect(attendance.getByRole("table")).toContainText("มา 1 จาก 2 ที่เช็กชื่อ");
  await newestWeekInView(page);
  if (process.env.E2E_SHOTS) await trends.screenshot({ path: `${process.env.E2E_SHOTS}/trends-1280.png` });

  // On a phone each chart scrolls inside its box; the page itself does not.
  await page.setViewportSize({ height: 812, width: 375 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await newestWeekInView(page);
  if (process.env.E2E_SHOTS) await page.getByRole("region", { name: "แนวโน้ม 12 สัปดาห์" }).screenshot({ path: `${process.env.E2E_SHOTS}/trends-375.png` });
});
