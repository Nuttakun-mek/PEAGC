import { expect, test } from "@playwright/test";

import { budget, pageTiming, watchPageErrors } from "./watch";

/**
 * Admin pages behind login on the live site, with a dedicated test admin account. Read-only: the
 * test signs in and opens pages, nothing is submitted. Credentials come only from the environment
 * (GitHub Actions secrets SMOKE_ADMIN_EMAIL / SMOKE_ADMIN_PASSWORD).
 */

const email = process.env.SMOKE_ADMIN_EMAIL;
const password = process.env.SMOKE_ADMIN_PASSWORD;

const adminPages = [
  "/admin",
  "/admin/members",
  "/admin/members?filter=pending",
  "/admin/employees",
  "/admin/lessons",
  "/admin/enroll",
  "/admin/events",
  "/admin/payments",
  "/admin/reports",
];

test.describe("admin pages", () => {
  test.skip(!email || !password, "Set SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD for a dedicated test admin");
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.locator('form input[name="email"]').fill(email ?? "");
    await page.locator('form input[name="password"]').fill(password ?? "");
    await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
    await expect(page).toHaveURL(/\/admin/);
  });

  for (const path of adminPages) {
    test(`${path} loads without errors`, async ({ page }) => {
      const errors = watchPageErrors(page);
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page).not.toHaveURL(/\/login|\/admin\/no-access/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("โหลดข้อมูลบางส่วนไม่สำเร็จ")).toHaveCount(0);
      await expect(page.getByText("เกิดข้อผิดพลาดชั่วคราว")).toHaveCount(0);
      expect(errors).toEqual([]);

      const timing = await pageTiming(page);
      expect(timing, "navigation timing").not.toBeNull();
      expect(timing!.serverMs, `${path}: HTML from the server`).toBeLessThan(budget.serverMs);
      expect(timing!.loadMs, `${path}: page load`).toBeLessThan(budget.loadMs);
    });
  }
});
