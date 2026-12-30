import { expect, test } from "@playwright/test";

import { budget, pageTiming, watchPageErrors } from "./watch";

/** Public pages and login redirects of the live site. Read-only. */

const pages = [
  { heading: "เข้าสู่ระบบ", path: "/login" },
  { heading: "สมัครสมาชิก", path: "/login?mode=signup" },
  { heading: "ลืมรหัสผ่าน", path: "/forgot-password" },
  { heading: "ประกาศความเป็นส่วนตัว", path: "/privacy" },
];

for (const { heading, path } of pages) {
  test(`${path} loads`, async ({ page }) => {
    const errors = watchPageErrors(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("เกิดข้อผิดพลาดชั่วคราว")).toHaveCount(0);
    expect(errors).toEqual([]);

    const timing = await pageTiming(page);
    expect(timing, "navigation timing").not.toBeNull();
    expect(timing!.serverMs, `${path}: HTML from the server`).toBeLessThan(budget.serverMs);
    expect(timing!.loadMs, `${path}: page load`).toBeLessThan(budget.loadMs);
  });
}

for (const path of ["/member", "/profile", "/admin", "/admin/members"]) {
  test(`${path} sends visitors to login`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });
}

test("the deployment reports the expected commit", async ({ request }) => {
  const expected = process.env.SMOKE_EXPECT_COMMIT;
  test.skip(!expected, "SMOKE_EXPECT_COMMIT is set by the post-deploy workflow");
  const response = await request.get("/api/version");
  expect(response.ok()).toBe(true);
  expect((await response.json()).commit).toBe(expected);
});

test("the lesson sign-up page loads", async ({ page }) => {
  const slug = process.env.SMOKE_ENROLL_SLUG;
  test.skip(!slug, "Set SMOKE_ENROLL_SLUG to a published hh69 project");
  const errors = watchPageErrors(page);
  const response = await page.goto(`/enroll/${slug}`);
  expect(response?.status()).toBe(200);
  expect(errors).toEqual([]);
});

test("the scripts of a page carry the mark of its script policy", async ({ request }) => {
  const response = await request.get("/login");
  const mark = /'nonce-([0-9a-f]{32})'/.exec(response.headers()["content-security-policy-report-only"] ?? "")?.[1];
  expect(mark, "policy with a mark").toBeTruthy();
  const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
  expect(scripts.length).toBeGreaterThan(3);
  expect(scripts.filter((tag) => !tag.includes(`nonce="${mark}"`))).toEqual([]);
});

test("pages carry the security headers", async ({ request }) => {
  const response = await request.get("/login");
  const headers = response.headers();
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["strict-transport-security"]).toContain("max-age=");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  // In the page itself: as a header it would hide the mark of the scripts (src/lib/security/script-policy.ts).
  expect(headers["content-security-policy"]).toBeUndefined();
  expect(await response.text()).toMatch(/<meta[^>]*object-src[^>]*http-equiv="Content-Security-Policy"/);
});
