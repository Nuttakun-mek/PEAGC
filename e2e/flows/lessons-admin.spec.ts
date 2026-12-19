import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, ensureClub, withDb } from "../support/local-db";

/**
 * /admin/lessons layout: each tab has its own "+ เพิ่ม…" button at the top of its list, the add
 * form opens in a side panel, a refused save keeps the panel open next to the error, and a save
 * closes it. Local database only (see e2e/support/local-env.ts).
 */

let admin: { email: string; password: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    admin = await createAdmin(db, await ensureClub(db));
  });
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(admin.email);
  await page.locator('form input[name="password"]').fill(admin.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
}

test("each tab offers its own add button; courses and packages are separate tabs", async ({ page }) => {
  await signIn(page);

  // The page header's button: "สร้างรอบเรียน" on the calendar only.
  const headerCreate = page.locator("main header").getByRole("link", { name: "สร้างรอบเรียน" });
  await page.goto("/admin/lessons");
  await expect(headerCreate).toBeVisible();

  await page.goto("/admin/lessons?tab=courses");
  await expect(page.getByRole("button", { name: "เพิ่มคอร์ส" })).toBeVisible();
  await expect(headerCreate).toHaveCount(0);
  await expect(page.getByRole("button", { name: "เพิ่มแพ็กเกจ" })).toHaveCount(0);

  await page.goto("/admin/lessons?tab=packages");
  await expect(page.getByRole("button", { name: "เพิ่มแพ็กเกจ" })).toBeVisible();
  await expect(page.getByRole("button", { name: "เพิ่มคอร์ส" })).toHaveCount(0);

  await page.goto("/admin/lessons?tab=coaches");
  await expect(page.getByRole("button", { name: "เพิ่มผู้สอน" })).toBeVisible();
  await expect(page.getByRole("button", { name: "เพิ่มสถานที่" })).toBeVisible();
});

test("adding a course: a refused save keeps the panel open, a save closes it and lists the course", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/lessons?tab=courses");
  const addCourse = page.getByRole("button", { name: "เพิ่มคอร์ส" });
  const panel = page.getByRole("dialog", { name: "เพิ่มคอร์สเรียน" });
  const save = panel.getByRole("button", { name: "บันทึกคอร์ส" });

  await addCourse.click();
  await expect(panel).toBeVisible();
  // Spaces pass the browser's "required" check; the server refuses an empty name.
  await panel.locator('input[name="name"]').fill("   ");
  await Promise.all([page.waitForURL(/status=program-missing/), save.click()]);
  await expect(page.getByText("กรุณากรอกชื่อคอร์สเรียน")).toBeVisible();
  await expect(panel).toBeVisible();

  await panel.locator('input[name="name"]').fill("E2E คอร์สแรก");
  await Promise.all([page.waitForURL(/status=program-created/), save.click()]);
  await expect(panel).toBeHidden();
  await expect(page.locator("summary", { hasText: "E2E คอร์สแรก" })).toBeVisible();

  // A second course right away: the URL status is the same as before, the panel still closes.
  await addCourse.click();
  await panel.locator('input[name="name"]').fill("E2E คอร์สที่สอง");
  await save.click();
  await expect(page.locator("summary", { hasText: "E2E คอร์สที่สอง" })).toBeVisible();
  await expect(panel).toBeHidden();
});
