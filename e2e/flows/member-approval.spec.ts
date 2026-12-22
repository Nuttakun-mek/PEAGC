import { expect, type Page, test } from "@playwright/test";

import { type Applicant, cleanup, createAdmin, E2E, seed, withDb } from "../support/local-db";

/**
 * Sign-up → staff approval → member number PEAGC-0100 → the hh69 lesson application made before
 * membership is linked to the member → entitlement history for staff and for the member →
 * forgotten password: a manager sets a temporary one and the member must pick a new one.
 * Local database only (see e2e/support/local-env.ts).
 */

const stamp = String(Date.now()).slice(-8);
const applicant: Applicant = {
  email: `e2e-member-${stamp}@${E2E.emailDomain}`,
  employeeCode: `E2E${stamp}`,
  firstName: "ทดสอบ",
  lastName: "ระบบอัตโนมัติ",
  nickname: "เทส",
  password: `Member-${stamp}-Pass`,
  phone: `08${stamp}`,
};

let admin: { email: string; password: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  await withDb(async (db) => {
    await cleanup(db);
    const { clubId } = await seed(db, applicant);
    admin = await createAdmin(db, clubId);
  });
  // The dev server compiles each route on its first visit (20 s and more here); do that up front
  // so the flow's own navigations are not timed against compilation.
  for (const path of ["/login", "/profile", "/member", "/member/lessons", "/admin", "/admin/members", "/admin/members/00000000-0000-0000-0000-000000000000"]) {
    await request.get(path, { maxRedirects: 0, timeout: 180_000 }).catch(() => undefined);
  }
});

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(email);
  await page.locator('form input[name="password"]').fill(password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
}

async function memberRow() {
  return withDb(async (db) => {
    const { rows } = await db.query<{ id: string; member_code: string | null; status: string }>(
      "select id, member_code, status from public.members where email = $1",
      [applicant.email],
    );
    return rows[0];
  });
}

test("applicant signs up and sends the membership application", async ({ page }) => {
  page.on("console", (message) => {
    if (/fast refresh|full reload|hydrat/i.test(message.text())) console.log(`[browser] ${message.text().slice(0, 200)}`);
  });
  await page.goto("/login?mode=signup");
  await page.locator('form input[name="email"]').fill(applicant.email);
  await page.locator('form input[name="password"]').fill(applicant.password);
  await page.locator('form input[name="confirmPassword"]').fill(applicant.password);
  await page.getByRole("button", { name: "สมัครสมาชิก" }).click();
  await expect(page).toHaveURL(/\/profile/, { timeout: 90_000 });
  // The first visit compiles the page in dev; type only once it has loaded and hydrated.
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "สมัครสมาชิก" })).toBeVisible();

  const fields: Array<[string, string]> = [
    ["firstName", applicant.firstName],
    ["lastName", applicant.lastName],
    ["nickname", applicant.nickname],
    ["phone", applicant.phone],
    ["lineId", `line-${stamp}`],
    ["employeeCode", applicant.employeeCode],
  ];
  for (const [name, value] of fields) await page.locator(`input[name="${name}"]`).fill(value);
  await page.locator('input[name="pdpaConsent"]').check();
  // Everything typed is still there when the form is sent.
  for (const [name, value] of fields) await expect(page.locator(`input[name="${name}"]`)).toHaveValue(value);
  // The status banner strips ?status= right after arrival, so wait for the navigation itself.
  // Not in the association list, so the application waits for staff.
  await Promise.all([
    page.waitForURL(/\/member\?status=pending-review/, { timeout: 120_000 }),
    page.getByRole("button", { name: "สมัครสมาชิก" }).click(),
  ]);
  const row = await memberRow();
  expect(row.status).toBe("pending_verification");
  expect(row.member_code).toBeNull();
});

test("staff approve: the member gets PEAGC-0100 and the lesson application is linked", async ({ page }) => {
  const row = await memberRow();
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);

  await page.goto(`/admin/members?member=${row.id}`);
  // Before approving, staff see the lesson application of the same employee code, already ticked.
  const card = page.locator(`#member-${row.id} form[data-review]`);
  await expect(card).toHaveAttribute("data-review", "ready");
  await expect(card).toContainText(E2E.cohortTitle);
  await expect(card.locator('input[name="bookingIds"]')).toBeChecked();
  await Promise.all([
    page.waitForURL(/status=approved/, { timeout: 120_000 }),
    card.getByRole("button", { name: "ยืนยันและอนุมัติ" }).click(),
  ]);

  const approved = await memberRow();
  expect(approved.status).toBe("active");
  expect(approved.member_code).toBe("PEAGC-0100");

  const { links, events } = await withDb(async (db) => ({
    events: (
      await db.query<{ delta_sessions: number; event_type: string; member_code: string | null }>(
        "select event_type, delta_sessions, member_code from public.lesson_entitlement_events where member_id = $1 order by id",
        [row.id],
      )
    ).rows,
    links: (await db.query<{ method: string; status: string }>("select status, method from public.lesson_applicant_links where member_id = $1", [row.id])).rows,
  }));
  expect(links).toEqual([{ method: "staff_confirmed", status: "linked" }]);
  expect(events).toEqual([
    { delta_sessions: E2E.sessionCount, event_type: "granted", member_code: "PEAGC-0100" },
    { delta_sessions: 0, event_type: "linked_member", member_code: "PEAGC-0100" },
  ]);

  await page.goto(`/admin/members/${row.id}`);
  const panel = page.locator("#lesson-applications");
  await expect(panel).toContainText(E2E.cohortTitle);
  await expect(panel).toContainText("จับคู่อัตโนมัติ");
  await expect(panel).toContainText(`ได้ ${E2E.sessionCount} คาบ`);
});

test("the member sees their entitlement history", async ({ page }) => {
  await signIn(page, applicant.email, applicant.password);
  await expect(page).toHaveURL(/\/member/);
  await page.goto("/member/lessons");
  const history = page.locator("#entitlements");
  await expect(history).toContainText("ได้รับสิทธิ์เรียน");
  await expect(history).toContainText(`ได้ ${E2E.sessionCount} คาบ`);
  await expect(history).toContainText("ผูกกับเลขสมาชิก");
});

test("forgotten password: a manager sets a temporary one, the member must choose a new one", async ({ browser, page }) => {
  const row = await memberRow();
  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/members/${row.id}`);
  const card = page.locator("#member-password");
  await card.getByRole("button", { name: "ตั้งรหัสผ่านชั่วคราว" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "ตั้งรหัสผ่านชั่วคราว" }).click();
  const temporary = (await card.getByTestId("temporary-password").textContent())?.trim() ?? "";
  expect(temporary).toMatch(/^[A-Za-z0-9]{12}$/);

  // The audit log records the reset, never the password itself.
  const audit = await withDb(async (db) =>
    (await db.query<{ text: string }>("select coalesce(after_data::text, '') || coalesce(metadata::text, '') as text from public.audit_logs where action = 'member.password_reset_by_admin' and entity_id = $1", [row.id])).rows,
  );
  expect(audit).toHaveLength(1);
  expect(audit[0].text).not.toContain(temporary);

  const member = await browser.newPage();
  // The old password stops working.
  await signIn(member, applicant.email, applicant.password);
  await expect(member).toHaveURL(/error=invalid-credentials/);

  // The temporary one works, but only for choosing a new password.
  await signIn(member, applicant.email, temporary);
  await expect(member).toHaveURL(/\/account\/password\?status=must-change/);
  await member.goto("/member/lessons");
  await expect(member).toHaveURL(/\/account\/password/);

  const newPassword = `New-${stamp}-Pass`;
  await member.locator('input[name="currentPassword"]').fill(temporary);
  await member.locator('input[name="password"]').fill(newPassword);
  await member.locator('input[name="confirmPassword"]').fill(newPassword);
  await member.getByRole("button", { name: "บันทึกรหัสผ่านใหม่" }).click();
  await expect(member.getByText("เปลี่ยนรหัสผ่านเรียบร้อยแล้ว")).toBeVisible();

  // The account is free again.
  await member.goto("/member/lessons");
  await expect(member).toHaveURL(/\/member\/lessons/);
  await member.close();
});

test("forgotten password: the member tells staff from the login page, staff answer from the members page", async ({ browser, page }) => {
  // No login: the request form, by phone number this time.
  const visitor = await browser.newPage();
  await visitor.goto("/forgot-password");
  await visitor.locator('input[name="contact"]').fill("0899999999");
  await visitor.getByRole("button", { name: "แจ้งผู้ดูแลชมรม" }).click();
  await expect(visitor).toHaveURL(/status=request-sent/);
  // A number nobody uses gets the same answer as a member's.
  await visitor.goto("/forgot-password");
  await visitor.locator('input[name="contact"]').fill(applicant.phone);
  await visitor.getByRole("button", { name: "แจ้งผู้ดูแลชมรม" }).click();
  await expect(visitor).toHaveURL(/status=request-sent/);

  await signIn(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  await page.getByRole("link", { name: /แจ้งลืมรหัสผ่าน 2 คน/ }).click();
  const queue = page.locator("#password-requests");
  const mine = queue.getByRole("listitem").filter({ hasText: `${applicant.firstName} ${applicant.lastName}` });
  await mine.getByRole("button", { name: "ตั้งรหัสผ่านชั่วคราว" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "ตั้งรหัสผ่านชั่วคราว" }).click();
  const temporary = (await mine.getByTestId("temporary-password").textContent())?.trim() ?? "";
  expect(temporary).toMatch(/^[A-Za-z0-9]{12}$/);

  // Closing the stranger's request refreshes the page; the temporary password is still there.
  await queue.getByRole("listitem").filter({ hasText: "ไม่พบสมาชิก" }).getByRole("button", { name: "ปิดคำขอ" }).click();
  await expect(page.getByText("ปิดคำขอแจ้งลืมรหัสผ่านแล้ว")).toBeVisible();
  await expect(mine).toContainText("ตั้งรหัสผ่านชั่วคราวแล้ว");

  // Each member row links straight to the reset card.
  const row = await memberRow();
  const listRow = page.locator(`#member-${row.id}`);
  await listRow.getByRole("button", { name: /ตัวเลือกเพิ่มเติม/ }).click(); // the row's other links are under "⋯"
  await listRow.getByRole("link", { name: /รีเซ็ตรหัสผ่าน/ }).click();
  await expect(page.locator("#member-password")).toBeVisible();

  await signIn(visitor, applicant.email, temporary);
  await expect(visitor).toHaveURL(/\/account\/password\?status=must-change/);
  await visitor.close();
});
