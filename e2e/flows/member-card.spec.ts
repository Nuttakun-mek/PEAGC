import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * Digital member card: the member opens their card with a QR; scanning it without a login shows
 * whether the membership is valid with the short name only; club staff see the full name; a new QR
 * makes the old one stop working. Local database only.
 */

const stamp = String(Date.now()).slice(-3);
const memberCode = `PEAGC-7${stamp}`;

let admin: { email: string; password: string };
let login: { email: string; id: string; password: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    login = await createLogin("card");
    await db.query("insert into public.profiles (id, display_name, phone) values ($1, 'สมใจ บัตรดี', '0812345678') on conflict (id) do nothing", [login.id]);
    await db.query(
      `insert into public.members (club_id, user_id, first_name, last_name, full_name, email, phone, status, member_code)
       values ($1, $2, 'สมใจ', 'บัตรดี', 'สมใจ บัตรดี', $3, '0812345678', 'active', $4)`,
      [clubId, login.id, login.email, memberCode],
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

const token = () =>
  withDb(async (db) => (await db.query<{ token: string }>("select t.token from public.member_card_tokens t join public.members m on m.id = t.member_id where m.user_id = $1", [login.id])).rows[0]?.token);

let firstToken = "";

test("the member opens their card with a QR from the home page", async ({ page }) => {
  await signIn(page, login);
  await expect(page).toHaveURL(/\/member/);
  await page.getByRole("link", { name: "แสดงบัตรพร้อม QR ให้เจ้าหน้าที่สแกน" }).click();
  await expect(page).toHaveURL(/\/member\/card/);
  const card = page.getByRole("region", { name: "บัตรสมาชิก" });
  await expect(card).toContainText("สมใจ บัตรดี");
  await expect(card).toContainText(memberCode);
  await expect(card).toContainText("ใช้งานได้");
  await expect(card.getByRole("img", { name: `QR บัตรสมาชิก ${memberCode}` })).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/member-card-375.png` });
  firstToken = (await token()) ?? "";
  expect(firstToken).toMatch(/^[0-9a-f]{64}$/);
});

test("scanning without a login: valid, short name only", async ({ page }) => {
  await page.goto(`/card/${firstToken}`);
  await expect(page.getByText("สมาชิกใช้งานได้")).toBeVisible();
  await expect(page.getByText("สมใจ บ.")).toBeVisible();
  await expect(page.getByText(memberCode)).toBeVisible();
  await expect(page.getByText("สมใจ บัตรดี")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "เปิดข้อมูลสมาชิก" })).toHaveCount(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/card-check-public.png` });
});

test("club staff see the full name and a link to the member", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/card/${firstToken}`);
  await expect(page.getByText("สมาชิกใช้งานได้")).toBeVisible();
  await expect(page.getByText("สมใจ บัตรดี")).toBeVisible();
  await expect(page.getByRole("link", { name: "เปิดข้อมูลสมาชิก" })).toBeVisible();
});

test("a new QR makes the old one stop, and a suspended member's card says so", async ({ page }) => {
  await signIn(page, login);
  await expect(page).toHaveURL(/\/member/);
  await page.goto("/member/card");
  await page.getByRole("button", { name: "เปลี่ยน QR ใหม่" }).click();
  await Promise.all([page.waitForURL(/status=card-renewed/), page.getByRole("dialog").getByRole("button", { name: "เปลี่ยน QR" }).click()]);
  const secondToken = await token();
  expect(secondToken).not.toBe(firstToken);

  await page.context().clearCookies();
  await page.goto(`/card/${firstToken}`);
  await expect(page.getByText("ไม่พบบัตรนี้")).toBeVisible();

  await withDb((db) => db.query("update public.members set status = 'suspended' where user_id = $1", [login.id]));
  await page.goto(`/card/${secondToken}`);
  await expect(page.getByText("บัตรใช้ไม่ได้")).toBeVisible();
  await expect(page.getByText("สถานะ: ระงับ")).toBeVisible();
});
