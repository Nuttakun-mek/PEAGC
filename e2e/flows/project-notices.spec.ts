import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, PAIRS, seedPairs, withDb } from "../support/local-db";

/**
 * ประกาศถึงผู้เรียน and the attendance files of a project: staff write to the whole project, one
 * group or one class; the learner linked to a member reads it in the app, the others are listed with
 * tap-to-call numbers; a double tap sends once. Then the two CSV files. Local database only.
 */

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let ids: Awaited<ReturnType<typeof seedPairs>>;
let learner: Login;
let learnerId: string;

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function shot(page: Page, name: string, fullPage = false) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage, path: `${process.env.E2E_SHOTS}/${name}.png` });
}

const staffNotices = async (memberId: string) =>
  query<{ body: string; link: string; subject: string }>(
    "select subject, body, metadata ->> 'link' as link from public.member_notifications where member_id = $1 and metadata ->> 'trigger' = 'hh69.staff_notice' order by created_at",
    [memberId],
  );
const sentCount = async () => Number((await query<{ n: string }>("select count(*) as n from hh69.notices where cohort_id = $1", [ids.cohortId]))[0].n);

async function openNoticeForm(page: Page) {
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=rounds`);
  await page.getByRole("button", { name: "เขียนประกาศ" }).click();
  const dialog = page.getByRole("dialog", { name: "เขียนประกาศถึงผู้เรียน" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
  });
  learner = await createLogin("notice-learner");
  await query("insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do nothing", [learner.id, "เอหนึ่ง ทดสอบ"]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, learner.id]);
  learnerId = (
    await query<{ id: string }>(
      `insert into public.members (club_id, user_id, full_name, nickname, email, status, member_type_id)
       values ($1, $2, 'เอหนึ่ง ทดสอบ', 'หนึ่ง', $3, 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
      [clubId, learner.id, learner.email],
    )
  )[0].id;
  // Group A: เอหนึ่ง (linked) and เอสอง (not a member); group B: บีหนึ่ง (not a member).
  ids = await withDb((db) => seedPairs(db, clubId, null));
  await query("insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method) values ($1, $2, $3, 'linked', 'manual')", [clubId, ids.a1, learnerId]);
});

test("the dialog counts who gets a notice in the app and who staff must call, for the project, a group and a class", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions`);
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);

  await page.setViewportSize({ height: 812, width: 375 });
  const dialog = await openNoticeForm(page);
  const count = dialog.getByTestId("notice-count");
  await expect(count).toContainText("ได้รับในแอป 1 คน");
  await expect(count).toContainText("ยังไม่ได้จับคู่กับบัญชีสมาชิก 2 คน");
  await shot(page, "notice-form-375");

  await dialog.getByLabel("กลุ่มเดียว").check();
  await expect(count).toContainText("เลือกกลุ่มก่อน");
  await dialog.locator('select[name="roundId"]').selectOption(ids.groupB);
  await expect(count).toContainText("ได้รับในแอป 0 คน");
  await expect(count).toContainText("ยังไม่ได้จับคู่กับบัญชีสมาชิก 1 คน");

  await dialog.getByLabel("ผู้เรียนในคาบเดียว").check();
  const [first] = await query<{ id: string }>("select id from hh69.sessions where round_id = $1 and session_index = 2", [ids.groupA]);
  await dialog.locator('select[name="sessionId"]').selectOption(first.id);
  await expect(count).toContainText("ได้รับในแอป 1 คน");
  await expect(count).toContainText("ยังไม่ได้จับคู่กับบัญชีสมาชิก 1 คน");
  // Nothing goes out until "ส่งประกาศ".
  expect(await sentCount()).toBe(0);
});

test("sending to the whole project: the learner reads it in the app, staff get the call list, a double tap sends once", async ({ browser, page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, admin);
  let dialog = await openNoticeForm(page);
  await dialog.locator('input[name="subject"]').fill("เปลี่ยนสนามวันเสาร์");
  await dialog.locator('textarea[name="body"]').fill("วันเสาร์นี้เรียนที่สนามสำรอง\nเวลาเดิม");
  await Promise.all([page.waitForURL(/status=notice-sent/), dialog.getByRole("button", { name: "ส่งประกาศ" }).click()]);
  await expect(page.getByText("ส่งประกาศแล้ว ได้รับในแอป 1 คน").first()).toBeVisible();

  const calls = page.getByTestId("notice-call-list");
  await expect(calls).toContainText("ต้องโทรแจ้งเอง 2 คน");
  await expect(calls).toContainText("เอสอง ทดสอบ");
  await expect(calls).toContainText("บีหนึ่ง ทดสอบ");
  await expect(calls.locator('a[href="tel:0800000000"]')).toHaveCount(2);
  await calls.scrollIntoViewIfNeeded();
  await shot(page, "notice-call-list-375");
  await expect(page.getByTestId("notice-list")).toContainText("เปลี่ยนสนามวันเสาร์");
  await expect(page.getByTestId("notice-list")).toContainText("ถึง ทั้งโครงการ");

  expect(await staffNotices(learnerId)).toEqual([
    { body: "วันเสาร์นี้เรียนที่สนามสำรอง\nเวลาเดิม", link: "/member#project-lessons", subject: `เปลี่ยนสนามวันเสาร์: ${PAIRS.cohortTitle}` },
  ]);
  const [audit] = await query<{ after_data: { in_app: number; not_linked: number } }>("select after_data from public.audit_logs where action = 'hh69_notice.sent' and club_id = $1", [clubId]);
  expect(audit.after_data).toMatchObject({ in_app: 1, not_linked: 2 });

  // The same form pressed twice in a row: one notice.
  dialog = await openNoticeForm(page);
  await dialog.getByLabel("กลุ่มเดียว").check();
  await dialog.locator('select[name="roundId"]').selectOption(ids.groupA);
  await dialog.locator('input[name="subject"]').fill("พรุ่งนี้เอาไม้ 7 มาด้วย");
  await dialog.locator('textarea[name="body"]').fill("ฝึกตีเหล็ก 7");
  await dialog.evaluate((element) => {
    const form = element.querySelector("form") as HTMLFormElement;
    form.requestSubmit();
    form.requestSubmit();
  });
  await page.waitForURL(/status=notice-(sent|duplicate)/);
  await expect.poll(sentCount).toBe(2);
  expect((await staffNotices(learnerId)).map((row) => row.subject)).toEqual([`เปลี่ยนสนามวันเสาร์: ${PAIRS.cohortTitle}`, `พรุ่งนี้เอาไม้ 7 มาด้วย: ${PAIRS.cohortTitle}`]);

  // The learner sees it on their member page, with a way to their classes.
  const mine = await browser.newPage({ viewport: { height: 812, width: 375 } });
  await signIn(mine, learner);
  await mine.goto("/member");
  const item = mine.locator("#inbox li").filter({ hasText: "เปลี่ยนสนามวันเสาร์" });
  await expect(item).toContainText("วันเสาร์นี้เรียนที่สนามสำรอง");
  await expect(item.getByRole("link", { name: "ดูรายละเอียด" })).toHaveAttribute("href", "/member#project-lessons");
  await item.scrollIntoViewIfNeeded();
  await shot(mine, "notice-learner-375");
  await mine.close();
});

test("a learner who cancelled hears nothing; a class with nobody in it cannot be sent to", async ({ page }) => {
  // ซีหนึ่ง signs up for group B and cancels: not counted any more.
  const [{ id: gone }] = await query<{ id: string }>(
    `insert into hh69.bookings (ref, cohort_id, round_id, emp_id, first_name, last_name, phone, terms_version, consented_at)
     values ($1, $2, $3, $1, 'ซีหนึ่ง', 'ทดสอบ', '0800000009', 1, now()) returning id`,
    [`PC1-${Date.now()}`, ids.cohortId, ids.groupB],
  );
  await query("update hh69.bookings set cancelled_at = now(), cancel_reason = 'ทดสอบ' where id = $1", [gone]);
  const [{ id: empty }] = await query<{ id: string }>(
    "insert into hh69.sessions (cohort_id, kind, starts_at, ends_at, capacity, min_to_run) values ($1, 'makeup', now() + interval '5 days', now() + interval '5 days 1 hour', 2, 1) returning id",
    [ids.cohortId],
  );
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  const dialog = await openNoticeForm(page);
  await expect(dialog.getByTestId("notice-count")).toContainText("ยังไม่ได้จับคู่กับบัญชีสมาชิก 2 คน");
  await dialog.getByLabel("ผู้เรียนในคาบเดียว").check();
  await dialog.locator('select[name="sessionId"]').selectOption(empty);
  await expect(dialog.getByTestId("notice-count")).toContainText("ไม่มีผู้เรียนที่จะได้รับประกาศนี้");
  await expect(dialog.getByRole("button", { name: "ส่งประกาศ" })).toBeDisabled();
  await query("delete from hh69.sessions where id = $1", [empty]);
});

test("the attendance files: one row per learner with every class, and one row per class", async ({ page }) => {
  await query(
    "update hh69.seats set status = 'attended', checked_in_at = now() where booking_id = $1 and session_id = (select id from hh69.sessions where round_id = $2 and session_index = 1)",
    [ids.a1, ids.groupA],
  );
  await query(
    "update hh69.seats set status = 'absent' where booking_id = $1 and session_id = (select id from hh69.sessions where round_id = $2 and session_index = 1)",
    [ids.a2, ids.groupA],
  );
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${ids.cohortId}`);
  const files = page.locator("section", { hasText: "ไฟล์รายงานการเข้าเรียน" });
  await expect(files.getByRole("link", { name: /รายคน/ })).toBeVisible();
  await files.scrollIntoViewIfNeeded();
  await shot(page, "report-files-375");

  const [download] = await Promise.all([page.waitForEvent("download"), files.getByRole("link", { name: /รายคน/ }).click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^${PAIRS.cohortSlug}-attendance-\\d{4}-\\d{2}-\\d{2}\\.csv$`));

  const people = await page.request.get(`/admin/enroll/report?cohort=${ids.cohortId}&kind=attendance`);
  expect(people.headers()["content-type"]).toContain("text/csv");
  const peopleText = await people.text();
  expect(peopleText.charCodeAt(0)).toBe(0xfeff);
  const lines = peopleText.slice(1).split("\r\n");
  const header = lines[0].split(",");
  expect(header.slice(0, 6)).toEqual(["กลุ่ม", "ชื่อ-นามสกุล", "ชื่อเล่น", "รหัสพนักงาน", "หมายเลขสมาชิก", "โทร"]);
  expect(header.filter((cell) => cell.startsWith("ครั้งที่"))).toHaveLength(PAIRS.sessionCount);
  expect(header.slice(-5)).toEqual(["มา", "สาย", "ขาด", "คืนสิทธิ์", "เหลือ"]);
  expect(lines).toHaveLength(4);
  const row = (name: string) => (lines.find((line) => line.includes(name)) ?? "").split(",");
  expect(row("เอหนึ่ง")[header.indexOf("ครั้งที่ 1")]).toBe("มา");
  expect(row("เอสอง")[header.indexOf("ครั้งที่ 1")]).toBe("ขาด");
  expect(row("เอหนึ่ง")[header.indexOf("มา")]).toBe("1");
  expect(row("เอสอง")[header.indexOf("ขาด")]).toBe("1");
  expect(row("บีหนึ่ง")[header.indexOf("ครั้งที่ 2")]).toBe("ยังไม่ถึง");

  const classes = await page.request.get(`/admin/enroll/report?cohort=${ids.cohortId}&kind=classes`);
  expect(classes.headers()["content-disposition"]).toMatch(new RegExp(`${PAIRS.cohortSlug}-classes-\\d{4}-\\d{2}-\\d{2}\\.csv`));
  const classLines = (await classes.text()).slice(1).split("\r\n");
  expect(classLines[0]).toBe("วันที่,เวลา,กลุ่ม,คาบ,ผู้สอน,สถานที่,สถานะ,เหตุผลที่ยกเลิก,จอง,มา,สาย,ขาด");
  const [{ n }] = await query<{ n: string }>("select count(*) as n from hh69.sessions where cohort_id = $1", [ids.cohortId]);
  expect(classLines).toHaveLength(Number(n) + 1);

  // Not staff: no file.
  await signIn(page, learner);
  const refused = await page.request.get(`/admin/enroll/report?cohort=${ids.cohortId}&kind=attendance`, { maxRedirects: 0 });
  expect(refused.status()).toBe(403);
});
