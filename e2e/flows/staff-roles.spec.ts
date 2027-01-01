import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * "สิทธิ์เจ้าหน้าที่": a club manager gives a member a staff role from the page, the member then
 * opens the admin pages that role allows, and loses them when the role is taken back. The last
 * manager cannot be taken away. Local database only.
 */

const stamp = String(Date.now()).slice(-6);
const memberCode = `PEAGC-9${stamp.slice(-3)}`;
const memberName = `กรรมการ ทดสอบสิทธิ์${stamp}`;

let admin: { email: string; password: string };
let login: { email: string; id: string; password: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    // The manager is a member too, so their own role shows a "ถอนสิทธิ์" button.
    await db.query(
      `insert into public.members (club_id, user_id, full_name, email, status, member_code)
       select $1, id, 'ผู้ดูแล ทดสอบสิทธิ์', email, 'active', $2 from auth.users where email = $3`,
      [clubId, `PEAGC-8${stamp.slice(-3)}`, admin.email],
    );
    login = await createLogin("staffrole");
    await db.query("insert into public.profiles (id, display_name, phone) values ($1, $2, '0812345678') on conflict (id) do nothing", [login.id, memberName]);
    await db.query(
      `insert into public.members (club_id, user_id, full_name, email, phone, status, member_code)
       values ($1, $2, $3, $4, '0812345678', 'active', $5)`,
      [clubId, login.id, memberName, login.email, memberCode],
    );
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

const staffList = (page: Page) => page.getByRole("region", { name: /เจ้าหน้าที่ปัจจุบัน/ });

test("a manager gives a member the committee role from the page", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto("/admin/settings");
  await page.getByRole("link", { name: "สิทธิ์เจ้าหน้าที่" }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/staff/);
  // The only manager is warned to add another.
  await expect(page.getByText("มีผู้ดูแลชมรมคนเดียว")).toBeVisible();

  await page.getByLabel("สมาชิก", { exact: true }).fill(memberCode);
  await page.locator('select[name="role"]').selectOption("committee");
  await Promise.all([page.waitForURL(/status=staff-granted/), page.getByRole("button", { name: "ให้สิทธิ์" }).click()]);
  await expect(page.getByText("ให้สิทธิ์แล้ว")).toBeVisible();
  const row = staffList(page).locator(`li[data-staff="${login.id}"]`);
  await expect(row).toContainText(memberName);
  await expect(row).toContainText("กรรมการ");
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/staff-roles.png` });

  const audit = await withDb(async (db) => (await db.query<{ n: string }>("select count(*)::text as n from public.audit_logs where action = 'staff_role.granted'")).rows[0].n);
  expect(audit).toBe("1");
});

test("the member opens the admin pages, and the last manager cannot be taken away", async ({ page }) => {
  await signIn(page, login);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto("/admin/members");
  await expect(page.getByRole("heading", { name: "รายชื่อสมาชิก" })).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto("/admin/settings/staff");
  const own = staffList(page).locator("li[data-staff]").filter({ hasText: "(คุณ)" });
  await own.getByRole("button", { name: /ถอนสิทธิ์ผู้ดูแลชมรม/ }).click();
  await Promise.all([page.waitForURL(/status=staff-last-manager/), page.getByRole("dialog").getByRole("button", { name: "ถอนสิทธิ์" }).click()]);
  await expect(page.getByText("ชมรมต้องมีผู้ดูแลชมรมอย่างน้อย 1 คน")).toBeVisible();
});

test("taking the role back closes the admin pages again", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto("/admin/settings/staff");
  const row = staffList(page).locator(`li[data-staff="${login.id}"]`);
  await row.getByRole("button", { name: /ถอนสิทธิ์กรรมการ/ }).click();
  await Promise.all([page.waitForURL(/status=staff-revoked/), page.getByRole("dialog").getByRole("button", { name: "ถอนสิทธิ์" }).click()]);
  await expect(staffList(page).locator(`li[data-staff="${login.id}"]`)).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, login);
  await expect(page).toHaveURL(/\/member/);
  await page.goto("/admin/members");
  await expect(page).not.toHaveURL(/\/admin\/members/);
});
