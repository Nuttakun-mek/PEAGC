import path from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * The script policy (report-only, src/lib/security/script-policy.ts): every page carries it, each
 * script on the page has the one-time mark, nothing the site itself does would be stopped, and a
 * script that is not ours ends up in the reports. The E2E workflow also reads the reports of the
 * whole run. Local database only.
 */

const HEADER = "content-security-policy-report-only";
let admin: { email: string; password: string };
let member: { email: string; id: string; password: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    member = await createLogin("policy");
    await db.query("insert into public.profiles (id, display_name, phone) values ($1, 'สมใจ ตรวจกฎ', '0812345678') on conflict (id) do nothing", [member.id]);
    await db.query(
      "insert into public.members (club_id, user_id, first_name, last_name, full_name, email, phone, status) values ($1, $2, 'สมใจ', 'ตรวจกฎ', 'สมใจ ตรวจกฎ', $3, '0812345678', 'active')",
      [clubId, member.id, member.email],
    );
    await db.query("insert into hh69.cohorts (club_id, title, slug, session_count, is_published) values ($1, 'E2E ตรวจกฎสคริปต์', 'e2e-script-policy', 10, true)", [clubId]);
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

/** What the browser says the policy would have stopped on this page. */
async function watch(page: Page) {
  const stopped: string[] = [];
  await page.exposeFunction("policyStopped", (what: string) => stopped.push(what));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { policyStopped: (what: string) => void }).policyStopped(`${location.pathname} ${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`);
    });
  });
  return stopped;
}

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function openMarked(page: Page, address: string) {
  const response = await page.goto(address);
  const mark = /'nonce-([0-9a-f]{32})'/.exec(response?.headers()[HEADER] ?? "")?.[1];
  expect(mark, `${address}: policy with a mark`).toBeTruthy();
  const marks = await page.evaluate(() => Array.from(document.scripts, (script) => script.nonce));
  expect(marks.length, address).toBeGreaterThan(3);
  expect(new Set(marks), `${address}: every script has the mark`).toEqual(new Set([mark]));
  return mark;
}

test("public pages: a new mark each time, on every script, and nothing would be stopped", async ({ page }) => {
  const stopped = await watch(page);
  const marks = [];
  for (const address of ["/login", "/login?mode=signup", "/forgot-password", "/privacy", "/apply", "/no-such-page"]) marks.push(await openMarked(page, address));
  // A policy that is already on the request (a hosting layer may add one) does not hide the mark.
  await page.setExtraHTTPHeaders({ "Content-Security-Policy": "frame-ancestors 'self'" });
  marks.push(await openMarked(page, "/login"));
  await page.setExtraHTTPHeaders({});
  expect(new Set(marks).size).toBe(marks.length);
  // The sign-up pages are left out of the proxy: this site's own scripts, no mark.
  const response = await page.goto("/enroll/e2e-script-policy");
  expect(response?.headers()[HEADER]).toBe("script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; report-uri /api/csp-report");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(stopped).toEqual([]);
});

test("member and staff pages, moving between them, and an iPhone photo that has to be converted", async ({ page }) => {
  const stopped = await watch(page);
  await signIn(page, member);
  for (const address of ["/member", "/member/card"]) await openMarked(page, address);
  await openMarked(page, "/profile");
  // Chromium cannot read HEIC: the converter runs in a worker, without eval. The button opens the chooser once the page is ready.
  await expect(async () => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 2_000 }), page.getByRole("button", { name: "เลือกรูป" }).click()]);
    await chooser.setFiles(path.join(__dirname, "../support/photo.heic"));
  }).toPass();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, admin);
  for (const address of ["/admin", "/admin/members", "/admin/lessons", "/admin/settings"]) await openMarked(page, address);
  await page.getByRole("link", { name: "กิจกรรม" }).first().click();
  await expect(page).toHaveURL(/\/admin\/events/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(stopped).toEqual([]);
});

test("a script that is not ours is reported once, without the search words", async ({ page }) => {
  const rows = () => withDb(async (db) => (await db.query("select directive, blocked, page, seen from public.script_policy_reports where page = '/privacy'")).rows);
  // As if someone had got scripts into the page's own HTML: they come without the one-time mark.
  await page.route("**/privacy?q=name", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ body: (await response.text()).replace("</body>", `${"<script>window.foreignScriptRan = true</script>".repeat(3)}</body>`), response });
  });
  await page.goto("/privacy?q=name");
  await expect.poll(rows).toEqual([{ blocked: "inline", directive: "script-src-elem", page: "/privacy", seen: 1 }]);
  // Enforced already, by the page itself: nobody can point the page's own links at another site.
  expect(
    await page.evaluate(() => {
      const base = document.createElement("base");
      base.href = "https://example.com/";
      document.head.append(base);
      return document.baseURI;
    }),
  ).toContain("/privacy");
  // Report-only: no script is stopped yet.
  expect(await page.evaluate(() => (window as unknown as { foreignScriptRan?: boolean }).foreignScriptRan)).toBe(true);
  await withDb((db) => db.query("delete from public.script_policy_reports where page = '/privacy'"));
});
