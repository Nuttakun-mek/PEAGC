import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, seedPairs, withDb } from "../support/local-db";

/**
 * "ขาดเรียนติดกัน": a learner who missed their latest classes in a row is listed, with a call button,
 * for staff on the project overview and for the instructor of those classes on /coach. A learner
 * who came in between is not. Local database only.
 */

let admin: { email: string; password: string };
let pro: { email: string; id: string; password: string };
let ids: Awaited<ReturnType<typeof seedPairs>>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    pro = await createLogin("absence-pro");
    const memberId = (
      await db.query<{ id: string }>(
        `insert into public.members (club_id, user_id, full_name, nickname, email, status, member_type_id)
         values ($1, $2, 'โปร ติดตามผู้เรียน', 'โปรติดตาม', $3, 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
        [clubId, pro.id, pro.email],
      )
    ).rows[0].id;
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, pro.id]);
    const coachId = (
      await db.query<{ id: string }>(
        "insert into public.lesson_coaches (club_id, full_name, nickname, user_id, member_id) values ($1, 'โปร ติดตามผู้เรียน', 'โปรติดตาม', $2, $3) returning id",
        [clubId, pro.id, memberId],
      )
    ).rows[0].id;
    ids = await seedPairs(db, clubId, coachId);
    // Three finished classes of group A, a week apart: เอหนึ่ง missed all three, เอสอง came to the middle one.
    const sessions = (
      await db.query<{ id: string }>(
        `insert into hh69.sessions (cohort_id, round_id, session_index, starts_at, ends_at, coach_id)
         select cohort_id, id, n, starts_at - (4 - n) * interval '7 days', ends_at - (4 - n) * interval '7 days', $2
         from hh69.rounds, generate_series(1, 3) n where id = $1 order by n returning id`,
        [ids.groupA, coachId],
      )
    ).rows.map((row) => row.id);
    const marks: Array<[string, string, string]> = [
      [sessions[0], ids.a1, "absent"],
      [sessions[1], ids.a1, "absent"],
      [sessions[2], ids.a1, "absent"],
      [sessions[0], ids.a2, "absent"],
      [sessions[1], ids.a2, "attended"],
      [sessions[2], ids.a2, "absent"],
    ];
    for (const [sessionId, bookingId, status] of marks) {
      await db.query("insert into hh69.seats (session_id, booking_id, status) values ($1, $2, $3)", [sessionId, bookingId, status]);
    }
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
}

test("staff see who missed classes in a row on the project overview", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/enroll/${ids.cohortId}`);
  const list = page.getByRole("region", { name: /ขาดเรียนติดกัน/ });
  await expect(list).toContainText("1 คน");
  const row = list.locator(`li[data-absence="${ids.a1}"]`);
  await expect(row).toContainText("เอหนึ่ง ทดสอบ");
  await expect(row).toContainText("ขาด 3 คาบติด");
  await expect(row).toContainText("ขาดรวม 3/3 คาบ");
  await expect(row.getByRole("link", { name: /080/ })).toHaveAttribute("href", /^tel:/);
  await expect(list.locator(`li[data-absence="${ids.a2}"]`)).toHaveCount(0);
  if (process.env.E2E_SHOTS) await list.screenshot({ path: `${process.env.E2E_SHOTS}/absence-list.png` });
});

test("the instructor sees the same learner on their own page", async ({ page }) => {
  await signIn(page, pro);
  await expect(page).toHaveURL(/\/coach/);
  const list = page.getByRole("region", { name: /ขาดเรียนติดกัน/ });
  await expect(list.locator(`li[data-absence="${ids.a1}"]`)).toContainText("ขาด 3 คาบติด");
  await expect(list.locator(`li[data-absence="${ids.a2}"]`)).toHaveCount(0);
});
