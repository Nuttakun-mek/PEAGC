import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { E2E_CRON_SECRET, localStack } from "../support/local-env";

/**
 * PDPA: an application turned down more than 90 days ago has its personal data erased by the daily
 * membership job (its profile photo too); one turned down 10 days ago is kept and staff see the day
 * it will go. An erased application cannot be brought back, and that login can apply again.
 * Local database and storage only.
 */

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let oldLogin: Login;
let oldId: string;
let recentId: string;

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

async function rejected(login: Login, name: string, phone: string, daysAgo: number) {
  await query("insert into public.profiles (id, display_name, phone) values ($1, $2, $3) on conflict (id) do nothing", [login.id, name, phone]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, login.id]);
  return (
    await query<{ id: string }>(
      `insert into public.members (club_id, user_id, full_name, first_name, last_name, email, phone, employee_code, applicant_type, status, status_reason, archived_at, applicant_message, avatar_url)
       values ($1, $2, $3, split_part($3, ' ', 1), split_part($3, ' ', 2), $4, $5, $6, 'staff', 'archived', 'application_rejected', now() - make_interval(days => $7), 'ไม่พบในฐานพนักงาน', $8) returning id`,
      [clubId, login.id, name, login.email, phone, `77${phone.slice(-4)}`, daysAgo, `http://127.0.0.1/storage/v1/object/public/member-avatars/${clubId}/${login.id}/1.png`],
    )
  )[0].id;
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
  });
  oldLogin = await createLogin("erase-old");
  oldId = await rejected(oldLogin, "เก่า เกินกำหนด", "0817770001", 91);
  recentId = await rejected(await createLogin("erase-recent"), "ใหม่ ยังเก็บ", "0817770002", 10);
  // The old applicant's profile photo, in the bucket the sign-up form uploads to.
  const stack = localStack();
  const storage = createClient(stack.apiUrl, stack.secretKey, { auth: { autoRefreshToken: false, persistSession: false } }).storage.from("member-avatars");
  const { error } = await storage.upload(`${clubId}/${oldLogin.id}/1.png`, new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), { upsert: true });
  expect(error).toBeNull();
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

test("staff see when a turned-down application will be erased", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/members?member=${recentId}`);
  await expect(page.locator("[data-erase-due]")).toContainText("ข้อมูลส่วนตัวจะถูกลบอัตโนมัติวันที่");
  await expect(page.getByRole("button", { name: "นำกลับมารอตรวจ" })).toBeVisible();
});

test("the daily job erases only the application older than 90 days, photo included", async ({ page, request }) => {
  expect((await request.get("/api/cron/membership")).status()).toBe(401);
  const response = await request.get("/api/cron/membership", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.erase).toEqual({ error: false, erased: 1, photos: 1 });
  expect(JSON.stringify(body)).not.toContain(oldLogin.id);

  const [old] = await query<{ email: string | null; full_name: string; phone: string | null; user_id: string | null }>("select full_name, phone, email, user_id from public.members where id = $1", [oldId]);
  expect(old).toEqual({ email: null, full_name: "ผู้สมัครที่ลบข้อมูลแล้ว", phone: null, user_id: null });
  const [recent] = await query<{ full_name: string; phone: string }>("select full_name, phone from public.members where id = $1", [recentId]);
  expect(recent).toEqual({ full_name: "ใหม่ ยังเก็บ", phone: "0817770002" });
  expect(await query("select 1 from storage.objects where bucket_id = 'member-avatars' and name like $1", [`${clubId}/${oldLogin.id}/%`])).toEqual([]);

  // Running it again the same day changes nothing.
  const again = await request.get("/api/cron/membership", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect((await again.json()).erase).toEqual({ error: false, erased: 0, photos: 0 });

  // Staff see it was erased; there is no way to bring it back.
  await signIn(page, admin);
  await page.goto(`/admin/members?member=${oldId}`);
  await expect(page.locator("[data-erased]")).toContainText("ลบข้อมูลส่วนตัวแล้ว");
  await expect(page.getByRole("button", { name: "นำกลับมารอตรวจ" })).toHaveCount(0);
  await expect(page.getByText("เก่า เกินกำหนด")).toHaveCount(0);
});

test("the erased applicant's login starts again from an empty form", async ({ page }) => {
  await signIn(page, oldLogin);
  await page.goto("/profile");
  await expect(page.getByText("ใบสมัครไม่ผ่านการอนุมัติ")).toHaveCount(0);
  await expect(page.locator('input[name="phone"]')).toHaveValue("");
  await expect(page.getByRole("heading", { level: 1, name: "สมัครสมาชิก" })).toBeVisible();
  await expect(page.getByRole("button", { exact: true, name: "สมัครสมาชิก" })).toBeEnabled();
});
