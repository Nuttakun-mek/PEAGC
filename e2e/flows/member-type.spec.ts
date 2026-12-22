import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, E2E, ensureClub, seedPairs, withDb } from "../support/local-db";

/**
 * Member types: an instructor signs up as one → staff approve them on the same card as everyone →
 * number, instructor page and group assignment follow by themselves. Then an ordinary member
 * becomes an instructor in the edit form, and the first one goes back to being a general member,
 * handing the classes over. Local database only (see e2e/support/local-env.ts).
 */

const stamp = String(Date.now()).slice(-8);
const pro = { email: `e2e-type-${stamp}@${E2E.emailDomain}`, password: `Pro-${stamp}-Pass` };
let admin: { email: string; password: string };
let general: { email: string; id: string; password: string };
let generalId: string;
let clubId: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    general = await createLogin("general");
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, general.id]);
    generalId = (
      await db.query<{ id: string }>(
        `insert into public.members (club_id, user_id, full_name, nickname, email, status, member_type_id)
         values ($1, $2, 'สมาชิก เปลี่ยนประเภท', 'โปรบี', $3, 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
        [clubId, general.id, general.email],
      )
    ).rows[0].id;
  });
});

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function shot(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: false, path: `${process.env.E2E_SHOTS}/${name}.png` });
}

const facts = async (email: string) =>
  (
    await query<{ asked: string | null; code: string | null; id: string; roles: number; status: string; type: string }>(
      `select m.id, m.member_code as code, m.status, t.name as type, m.coach_request_status as asked,
              (select count(*)::int from public.user_roles r where r.user_id = m.user_id and r.role_key = 'coach') as roles
         from public.members m join public.member_types t on t.id = m.member_type_id where m.email = $1`,
      [email],
    )
  )[0];

test("sign-up: ผู้สอน needs no employee code and no sponsor, and waits for staff", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await page.goto("/login?mode=signup");
  await page.locator('form input[name="email"]').fill(pro.email);
  await page.locator('form input[name="password"]').fill(pro.password);
  await page.locator('form input[name="confirmPassword"]').fill(pro.password);
  await page.getByRole("button", { name: "สมัครสมาชิก" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await page.waitForLoadState("networkidle");

  // A general member still has to say who they are.
  await expect(page.locator('input[name="employeeCode"]')).toHaveAttribute("required", "");
  await page.getByRole("radio", { name: /^ผู้สอน/ }).check();
  await expect(page.locator('input[name="employeeCode"]')).not.toHaveAttribute("required", "");
  await expect(page.locator('input[name="applicantType"]')).toHaveCount(0);
  await page.getByRole("radio", { name: /^ผู้สอน/ }).scrollIntoViewIfNeeded();
  await shot(page, "signup-instructor-375");

  for (const [name, value] of [["firstName", "โปรใหม่"], ["lastName", "สมัครเอง"], ["nickname", "โปรเอ"], ["phone", `08${stamp}`], ["lineId", "pro-a"]]) await page.locator(`input[name="${name}"]`).fill(value);
  await page.locator('input[name="pdpaConsent"]').check();
  await Promise.all([page.waitForURL(/\/member\?status=pending-review/), page.getByRole("button", { name: "สมัครสมาชิก" }).click()]);
  // Only a request: no rights yet.
  expect(await facts(pro.email)).toMatchObject({ asked: "requested", code: null, roles: 0, status: "pending_verification", type: "สมาชิกทั่วไป" });
});

test("one press approves an instructor: number, instructor page, list of instructors", async ({ browser, page }) => {
  await signIn(page, admin);
  await page.goto("/admin/members");
  const { id } = await facts(pro.email);
  // Pending rows open the review queue one applicant at a time.
  await page.locator(`#member-${id}`).getByRole("link", { exact: true, name: "ตรวจ" }).click();
  const card = page.locator(`#review-queue form[data-review][data-member="${id}"]`);
  await expect(card).toContainText("สมัครเป็นผู้สอน");
  await expect(card.getByRole("radio", { name: /ผู้สอน/ })).toBeChecked();
  await expect(card).toContainText("PEAGC-TP/GI-01");
  // Not approved together with the others, and not in the queue for approved members.
  await expect(page.locator(`#member-${id} input[name="memberIds"]`)).toHaveCount(0);
  await expect(page.locator("#coach-requests")).toHaveCount(0);
  await card.scrollIntoViewIfNeeded();
  await shot(page, "approve-instructor");

  await card.getByRole("button", { name: "ยืนยันและอนุมัติ" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "ตรวจแล้ว อนุมัติ" }).click();
  await expect(page.getByText("อนุมัติ โปรใหม่ สมัครเอง เป็นผู้สอนแล้ว · เลขสมาชิก PEAGC-TP/GI-01")).toBeVisible();
  expect(await facts(pro.email)).toMatchObject({ asked: "approved", code: "PEAGC-TP/GI-01", roles: 1, status: "active", type: "ผู้สอน" });

  await page.goto("/admin/lessons?tab=coaches");
  const row = page.locator('details[id^="coach-"]', { hasText: "โปรใหม่ สมัครเอง" });
  await expect(row.locator("summary").first()).toContainText("PEAGC-TP/GI-01");
  // Name and phone are the member's; only the teaching name is edited here.
  await row.locator("summary").first().getByText("แก้ไข").click();
  await expect(row.locator('input[name="fullName"]')).toHaveCount(0);
  await expect(row.locator('input[name="coachCodeNo"]')).toHaveCount(0);
  await row.locator('input[name="nickname"]').fill("โปรเอ มือหนึ่ง");
  await shot(page, "instructors-page");
  await row.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect(row.locator("summary").first()).toContainText("โปรเอ มือหนึ่ง");

  const mine = await browser.newPage();
  await signIn(mine, pro);
  await mine.goto("/coach");
  await expect(mine).toHaveURL(/\/coach/);
  await expect(mine.getByText("ยังไม่พบตารางสอนของคุณ")).toHaveCount(0);
  // Their own page says what they are and cannot change it.
  await mine.goto("/profile");
  await expect(mine.getByText("หากต้องการเปลี่ยนประเภท กรุณาติดต่อเจ้าหน้าที่")).toBeVisible();
  await expect(mine.locator('input[name="memberKind"]')).toHaveCount(0);
  await mine.locator('input[name="nickname"]').fill("เอ");
  await Promise.all([mine.waitForURL(/\/member\?status=profile-saved/), mine.getByRole("button", { name: "บันทึกข้อมูล" }).click()]);
  expect(await facts(pro.email)).toMatchObject({ asked: "approved", code: "PEAGC-TP/GI-01", roles: 1, status: "active", type: "ผู้สอน" });
  await mine.close();
});

const editForm = (page: Page, id: string) => page.locator(`#member-${id} form`).filter({ has: page.locator('select[name="memberTypeId"]') });

test("edit form: a member becomes an instructor, and an instructor hands over the classes to stop", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/members?member=${generalId}`);
  let form = editForm(page, generalId);
  await form.locator('select[name="memberTypeId"]').selectOption({ label: "ผู้สอน" });
  await expect(form).toContainText("เปลี่ยนเลขสมาชิกเป็นเลขผู้สอน PEAGC-TP/GI-02");
  await form.scrollIntoViewIfNeeded();
  await shot(page, "general-to-instructor");
  await form.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect(page.getByText("บันทึกการแก้ไขแล้ว · เลขสมาชิกใหม่ PEAGC-TP/GI-02")).toBeVisible();
  expect(await facts(general.email)).toMatchObject({ code: "PEAGC-TP/GI-02", roles: 1, type: "ผู้สอน" });

  // An instructor whose data must be checked again stays one: the card starts on their type.
  await query("update public.members set status = 'pending_verification' where id = $1", [generalId]);
  await page.goto("/admin/members");
  await page.locator(`#member-${generalId}`).getByRole("link", { exact: true, name: "ตรวจ" }).click();
  const card = page.locator(`#review-queue form[data-review][data-member="${generalId}"]`);
  await expect(card.getByRole("radio", { name: /ผู้สอน เลข PEAGC-TP\/GI-02/ })).toBeChecked();
  await card.getByRole("button", { name: "ยืนยันและอนุมัติ" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "ตรวจแล้ว อนุมัติ" }).click();
  await expect(page.getByText(/อนุมัติ สมาชิก เปลี่ยนประเภท เป็นผู้สอนแล้ว/)).toBeVisible();
  expect(await facts(general.email)).toMatchObject({ code: "PEAGC-TP/GI-02", roles: 1, status: "active", type: "ผู้สอน" });

  // The filter shows the instructors only.
  const [{ id: typeId }] = await query<{ id: string }>("select id from public.member_types where club_id = $1 and is_instructor", [clubId]);
  await page.goto(`/admin/members?type=${typeId}`);
  await expect(page.locator('li[id^="member-"]')).toHaveCount(2);

  // The first instructor teaches a project; no longer an instructor = someone must take over.
  const first = await facts(pro.email);
  const [{ id: coachA }] = await query<{ id: string }>("select id from public.lesson_coaches where member_id = $1", [first.id]);
  const [{ id: coachB }] = await query<{ id: string }>("select id from public.lesson_coaches where member_id = $1", [generalId]);
  const ids = await withDb((db) => seedPairs(db, clubId, coachA));
  await query(
    `insert into hh69.sessions (cohort_id, round_id, session_index, starts_at, ends_at, coach_id, coach_name)
     select cohort_id, id, 1, now() + interval '2 days', now() + interval '2 days 1 hour', $2, 'โปรเอ' from hh69.rounds where cohort_id = $1`,
    [ids.cohortId, coachA],
  );
  await query("update hh69.rounds set coach_id = $2 where cohort_id = $1", [ids.cohortId, coachA]);

  await page.goto(`/admin/members?member=${first.id}`);
  // Deleting them instead is refused with the way out.
  await page.locator(`#member-${first.id}`).getByRole("button", { name: "ลบสมาชิก" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "ลบสมาชิก" }).click();
  await expect(page.getByText("สมาชิกนี้เป็นผู้สอน เปลี่ยนประเภทเป็นสมาชิกทั่วไป")).toBeVisible();

  form = editForm(page, first.id);
  await form.locator('select[name="memberTypeId"]').selectOption({ label: "สมาชิกทั่วไป" });
  const replacement = form.locator('select[name="replacementCoachId"]');
  await expect(form).toContainText(/ยังมี \d+ กลุ่ม · \d+ คาบ ที่ต้องสอน/);
  await form.scrollIntoViewIfNeeded();
  await shot(page, "instructor-to-general");
  await replacement.selectOption(coachB);
  await form.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect(page.getByText("บันทึกการแก้ไขแล้ว")).toBeVisible();
  expect(await facts(pro.email)).toMatchObject({ asked: null, roles: 0, type: "สมาชิกทั่วไป" });
  expect((await facts(pro.email)).code).toMatch(/^PEAGC-\d{4}$/);
  expect(await query("select distinct coach_id, coach from hh69.rounds where cohort_id = $1", [ids.cohortId])).toEqual([{ coach: "โปรบี", coach_id: coachB }]);
  expect(await query("select distinct coach_id, coach_name from hh69.sessions where cohort_id = $1", [ids.cohortId])).toEqual([{ coach_id: coachB, coach_name: "โปรบี" }]);

  // Not an instructor any more: /coach is closed.
  await page.context().clearCookies();
  await signIn(page, pro);
  await page.goto("/coach");
  await expect(page).not.toHaveURL(/\/coach/);
});
