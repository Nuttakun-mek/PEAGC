import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * Staff send an application back for changes or turn it down, with a reason the applicant reads.
 * Sent back: it keeps waiting, the applicant fixes it and saves, staff see it came back.
 * Turned down: archived, the applicant sees why and cannot send it again; staff can reopen it.
 * Local database only.
 */

const stamp = String(Date.now()).slice(-7);
const applicant = { employeeCode: `DC${stamp}`, firstName: "ส่งกลับ", lastName: "ทดสอบเหตุผล", phone: `081${stamp}` };
const returnReason = "รหัสพนักงานไม่ตรงกับชื่อ-นามสกุล กรุณาตรวจสอบรหัสพนักงาน";
const rejectReason = "สมัครซ้ำกับบัญชีที่มีอยู่แล้ว";

let admin: { email: string; password: string };
let login: { email: string; id: string; password: string };
let memberId = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    login = await createLogin("decline");
    await db.query("insert into public.profiles (id, display_name, phone, line_id) values ($1, $2, $3, 'line-decline') on conflict (id) do nothing", [
      login.id,
      `${applicant.firstName} ${applicant.lastName}`,
      applicant.phone,
    ]);
    memberId = (
      await db.query<{ id: string }>(
        `insert into public.members (club_id, user_id, full_name, first_name, last_name, nickname, email, phone, line_id, employee_code, applicant_type, status, pdpa_consent_at)
         values ($1, $2, $3, $4, $5, 'ส่ง', $6, $7, 'line-decline', $8, 'staff', 'pending_verification', now()) returning id`,
        [clubId, login.id, `${applicant.firstName} ${applicant.lastName}`, applicant.firstName, applicant.lastName, login.email, applicant.phone, applicant.employeeCode],
      )
    ).rows[0].id;
    admin = await createAdmin(db, clubId);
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

async function openQueue(page: Page) {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/members?filter=pending&review=${memberId}`);
}

const declineForm = (page: Page) => page.locator(`#review-queue form[data-decline="${memberId}"]`);

async function row() {
  return withDb(
    async (db) =>
      (
        await db.query<{
          applicant_message: string | null;
          archived_at: string | null;
          resubmitted_at: string | null;
          review_returned_at: string | null;
          status: string;
          status_reason: string | null;
        }>("select status, archived_at, status_reason, applicant_message, review_returned_at, resubmitted_at from public.members where id = $1", [memberId])
      ).rows[0],
  );
}

test("staff send the application back: it keeps waiting and carries the reason", async ({ page }) => {
  await openQueue(page);
  const form = declineForm(page);
  await form.getByText("ส่งกลับให้แก้ไข หรือไม่อนุมัติ").click();
  // No reason, no answer: the field is required.
  await form.getByRole("button", { name: "ส่งกลับให้แก้ไข" }).click();
  await expect(page).not.toHaveURL(/status=review-returned/);

  await form.getByLabel("เหตุผลถึงผู้สมัคร").fill(returnReason);
  await Promise.all([page.waitForURL(/status=review-returned/), form.getByRole("button", { name: "ส่งกลับให้แก้ไข" }).click()]);
  await expect(page.getByText(`ส่งใบสมัครของ ${applicant.firstName} ${applicant.lastName} กลับให้แก้ไขแล้ว`)).toBeVisible();
  await expect(page.locator(`#member-${memberId}`)).toContainText("ส่งกลับให้แก้ไขแล้ว");

  expect(await row()).toMatchObject({ applicant_message: returnReason, archived_at: null, resubmitted_at: null, status: "pending_verification" });
  expect((await row()).review_returned_at).not.toBeNull();
});

test("the applicant sees what to fix, saves again, and staff see it came back", async ({ page }) => {
  await signIn(page, login);
  await expect(page).toHaveURL(/\/member/);
  await expect(page.getByText("เจ้าหน้าที่ขอให้แก้ไขใบสมัคร", { exact: true })).toBeVisible();
  await expect(page.getByText(returnReason, { exact: true })).toBeVisible();
  // The same is in the member's inbox (and went to their phone).
  await expect(page.locator("#inbox")).toContainText(returnReason);

  await page.getByRole("link", { name: "แก้ไขใบสมัคร" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByText("เจ้าหน้าที่ขอให้แก้ไขใบสมัคร")).toBeVisible();
  await page.locator('input[name="nickname"]').fill("แก้แล้ว");
  await Promise.all([page.waitForURL(/status=pending-review/), page.getByRole("button", { name: "บันทึกข้อมูล" }).click()]);

  const saved = await row();
  expect(saved.review_returned_at).toBeNull();
  expect(saved.resubmitted_at).not.toBeNull();
  expect(saved.status).toBe("pending_verification");

  await page.context().clearCookies();
  await openQueue(page);
  await expect(page.locator(`#review-queue form[data-member="${memberId}"]`)).toContainText("แก้ไขแล้วส่งใหม่");
  await expect(page.locator(`#member-${memberId}`)).toContainText("แก้ไขแล้วส่งใหม่");
});

test("staff turn it down: archived, and the applicant reads why and cannot send it again", async ({ page }) => {
  await openQueue(page);
  const form = declineForm(page);
  await form.getByText("ส่งกลับให้แก้ไข หรือไม่อนุมัติ").click();
  await form.getByLabel("เหตุผลถึงผู้สมัคร").fill(rejectReason);
  await form.getByRole("button", { name: "ไม่อนุมัติ" }).click();
  await Promise.all([page.waitForURL(/status=review-rejected/), page.getByRole("dialog").getByRole("button", { name: "ไม่อนุมัติ" }).click()]);
  await expect(page.getByText(`บันทึกว่าไม่อนุมัติ ${applicant.firstName} ${applicant.lastName} แล้ว`)).toBeVisible();
  await expect(page.locator(`#member-${memberId}`)).toHaveCount(0);

  const closed = await row();
  expect(closed).toMatchObject({ applicant_message: rejectReason, status: "archived", status_reason: "application_rejected" });
  expect(closed.archived_at).not.toBeNull();

  await page.context().clearCookies();
  await signIn(page, login);
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByText("ใบสมัครไม่ผ่านการอนุมัติ")).toBeVisible();
  await expect(page.getByText(`เหตุผล: ${rejectReason}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "บันทึกข้อมูล" })).toBeDisabled();

  // The home page says so too (the same notice also sits in the applicant's notifications).
  await page.goto("/member");
  await expect(page.getByText("ใบสมัครไม่ผ่านการอนุมัติ", { exact: true })).toBeVisible();
  await expect(page.getByText(`เหตุผล: ${rejectReason}`, { exact: true })).toBeVisible();
});

test("staff reopen a turned-down application: it waits for review again", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  // The archived application opens in the edit view, like any member.
  await page.goto(`/admin/members?member=${memberId}`);
  await expect(page.getByText(`เหตุผลที่ผู้สมัครเห็น: ${rejectReason}`)).toBeVisible();
  await Promise.all([page.waitForURL(/status=application-reopened/), page.getByRole("button", { name: "นำกลับมารอตรวจ" }).click()]);
  await expect(page.getByText("นำใบสมัครกลับมารอตรวจแล้ว")).toBeVisible();

  expect(await row()).toMatchObject({ applicant_message: null, archived_at: null, status: "pending_verification", status_reason: null });
});
