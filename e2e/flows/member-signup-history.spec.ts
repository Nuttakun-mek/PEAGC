import { type Browser, expect, type Page } from "@playwright/test";

import { test } from "../support/browser";
import { enableEventModules, seedEntry, seedEvent, seedMember, seedPayment } from "../support/events";
import { type Applicant, cleanup, createAdmin, createLogin, E2E, seed, withDb } from "../support/local-db";

/**
 * Somebody enters a competition without an account and joins the club afterwards: the membership
 * form starts with what they wrote on the entry, and once staff approve, the entry, its payment and
 * the course they had applied for stand in one "ประวัติการสมัคร", on their own page and on the
 * staff's. Local database only.
 */

const EVENT = "คัดตัวนักกีฬา E2E";
const OUTING = "ออกรอบประจำเดือน E2E";

const stamp = String(Date.now()).slice(-8);
const entrant: Applicant = {
  email: `e2e-history-${stamp}@${E2E.emailDomain}`,
  employeeCode: `E2E${stamp}`,
  firstName: "ธนา",
  lastName: "วงสวิง",
  nickname: "นา",
  password: `Member-${stamp}-Pass`,
  phone: `08${stamp}`,
};
/** Asked on the entry only: the membership form takes these over with the rest. */
const onEntry = { associationCode: "90010", department: "กองทดสอบ", titlePrefix: "นาย" };

let admin: { email: string; password: string };
/** A member already, who signed up for the outing with one press before staff gave it a form. */
let other: { email: string; id: string; password: string };
let entry: { registrationId: string; token: string };
let eventId = "";
let outing: { event_id: string; id: string };
/** What the entrant had sent in for a course. */
let course: { cohort_id: string; id: string };
let memberId = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const { clubId } = await seed(db, entrant);
    course = (await db.query<typeof course>("select b.id, b.cohort_id from hh69.bookings b join hh69.cohorts c on c.id = b.cohort_id where c.slug = $1", [E2E.cohortSlug])).rows[0];
    admin = await createAdmin(db, clubId);
    other = await createLogin("history-other");
    await enableEventModules(db, clubId);

    eventId = await seedEvent(db, clubId, { fee: 500, name: EVENT, requireAssociation: true, requireClubMember: true });
    entry = await seedEntry(db, eventId, {
      associationCode: onEntry.associationCode,
      code: entrant.employeeCode,
      first: entrant.firstName,
      last: entrant.lastName,
      phone: entrant.phone,
      prefix: onEntry.titlePrefix,
    });
    await db.query("update public.event_entries set department = $2 where registration_id = $1", [entry.registrationId, onEntry.department]);
    await seedPayment(db, clubId, entry.registrationId, { amount: 500 });

    const otherMember = await seedMember(db, clubId, { code: "E2E-7102", email: other.email, first: "ปิติ", last: "กรีนเรียบ", userId: other.id });
    const outingId = await seedEvent(db, clubId, { divisions: [], entryMode: "member", fee: 500, name: OUTING, slug: null });
    outing = (
      await db.query<typeof outing>("insert into public.event_registrations (club_id, event_id, member_id, status) values ($1, $2, $3, 'pending_payment') returning id, event_id", [
        clubId,
        outingId,
        otherMember,
      ])
    ).rows[0];
    await db.query("update public.events set entry_mode = 'form_members', entry_slug = 'e2e-outing' where id = $1", [outingId]);
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

const query = <T extends Record<string, unknown>>(sql: string, values: unknown[]) => withDb(async (db) => (await db.query<T>(sql, values)).rows);

const field = (page: Page, name: string) => page.locator(`form input[name="${name}"]`);

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await field(page, "email").fill(who.email);
  await field(page, "password").fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/(member|admin)/);
}

/** Members and entrants come on a phone; staff use the wide page of the test itself. */
async function onPhone(browser: Browser, who?: { email: string; password: string }) {
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  const page = await context.newPage();
  if (who) await signIn(page, who);
  return { context, page };
}

/** From the entrant's own page to the membership form, or to creating the login first. */
async function join(page: Page) {
  await page.goto(`/apply/entry/${entry.token}`, { waitUntil: "networkidle" });
  const section = page.locator("#membership");
  await expect(section).toContainText("ต้องเป็นสมาชิกชมรมก่อนวันแข่ง");
  await section.getByRole("button", { name: "สมัครสมาชิกชมรม" }).click();
}

/** The membership form itself, not the "next" of the login page. */
const FORM = /^[^?]*\/profile/;

async function expectFields(page: Page, values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) await expect(field(page, name)).toHaveValue(value);
}

/** One line of "ประวัติการสมัคร". */
const row = (page: Page, id: string) => page.locator(`#sign-ups [data-signup="${id}"]`);

/** Nothing sticks out sideways on the narrowest phone; pictures when asked. */
async function look(page: Page, name: string) {
  await page.setViewportSize({ height: 812, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  for (const width of process.env.E2E_SHOTS ? [1280, 375] : [375]) {
    await page.setViewportSize({ height: 812, width });
    if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/signup-history-${name}-${width}.png` });
  }
}

test("a member who opens somebody's entry keeps their own data", async ({ browser }) => {
  const { context, page } = await onPhone(browser, other);
  await join(page);
  await expect(page).toHaveURL(FORM);
  await expectFields(page, { employeeCode: "E2E-7102", firstName: "ปิติ", lastName: "กรีนเรียบ" });
  await expect(page.getByText("เติมข้อมูลจากใบสมัคร")).toHaveCount(0);
  await context.close();
});

test("the entrant joins the club: the form is filled in from the entry, and the address says nothing", async ({ browser }) => {
  const { context, page } = await onPhone(browser);
  const carried = async () => (await context.cookies()).find((cookie) => cookie.name === "peagc_entry");
  await join(page);
  await expect(page).toHaveURL(/\/login\?mode=signup&next=\/profile$/);
  // Only the key of the entry goes along, out of reach of scripts.
  expect(await carried()).toMatchObject({ httpOnly: true, sameSite: "Lax", value: entry.token });

  await field(page, "email").fill(entrant.email);
  await field(page, "password").fill(entrant.password);
  await field(page, "confirmPassword").fill(entrant.password);
  await page.getByRole("button", { name: "สมัครสมาชิก" }).click();
  await expect(page).toHaveURL(FORM);
  await expect(page.getByText(`เติมข้อมูลจากใบสมัคร ${EVENT} ให้แล้ว`)).toBeVisible();
  const { employeeCode, firstName, lastName, phone: mobile } = entrant;
  const filledIn = { ...onEntry, employeeCode, firstName, lastName, phone: mobile };
  await expectFields(page, filledIn);
  await look(page, "form");

  // On a shared phone the next person gets an empty form. Pressed by mistake: open the entry again.
  await page.getByRole("button", { name: "ไม่ใช่ข้อมูลของฉัน" }).click();
  await expectFields(page, { employeeCode: "", firstName: "", lastName: "", phone: "" });
  await expect(field(page, "associationCode")).toHaveCount(0);
  expect(await carried()).toBeUndefined();
  await join(page);
  await expect(page).toHaveURL(FORM);
  await expectFields(page, filledIn);

  await field(page, "nickname").fill(entrant.nickname);
  await field(page, "lineId").fill(`line-${stamp}`);
  await field(page, "pdpaConsent").check();
  await Promise.all([page.waitForURL(/\/member\?status=pending-review/), page.getByRole("button", { name: "สมัครสมาชิก" }).click()]);
  expect(await carried()).toBeUndefined();

  const [member] = await query<{ id: string }>("select id, status, title_prefix, department, association_member_code from public.members where email = $1", [entrant.email]);
  expect(member).toMatchObject({ association_member_code: onEntry.associationCode, department: onEntry.department, status: "pending_verification", title_prefix: onEntry.titlePrefix });
  memberId = member.id;

  await page.goto(`/apply/entry/${entry.token}`);
  await expect(page.locator("#membership")).toContainText("รออนุมัติ");
  await context.close();
});

test("staff approve: entry, payment and course are the member's, in one history on the staff page", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/members?member=${memberId}`, { waitUntil: "networkidle" });
  const card = page.locator(`#member-${memberId} form[data-review]`);
  await expect(card).toHaveAttribute("data-review", "ready");
  await Promise.all([page.waitForURL(/status=approved/), card.getByRole("button", { name: "ยืนยันและอนุมัติ" }).click()]);
  expect(
    await query("select r.member_id as entry, p.member_id as payment from public.event_registrations r join public.payment_records p on p.event_registration_id = r.id where r.id = $1", [entry.registrationId]),
  ).toEqual([{ entry: memberId, payment: memberId }]);

  await page.goto(`/admin/members/${memberId}`, { waitUntil: "networkidle" });
  await expect(row(page, entry.registrationId)).toContainText(EVENT);
  await expect(row(page, entry.registrationId)).toContainText("รอตรวจสิทธิ์ · ส่งสลิปแล้ว");
  await expect(row(page, entry.registrationId).getByRole("link")).toHaveAttribute("href", `/admin/events/${eventId}`);
  await expect(row(page, course.id)).toContainText(E2E.cohortTitle);
  await expect(row(page, course.id).getByRole("link")).toHaveAttribute("href", `/admin/enroll/${course.cohort_id}`);
  // Not in the association's directory, so staff see the number the person gave.
  await expect(page.locator("#directory")).toContainText(onEntry.associationCode);
  await look(page, "staff");
});

test("the member finds the entry on their page and in their history; its key stays on the server", async ({ browser, request }) => {
  const { context, page } = await onPhone(browser, entrant);
  await page.goto("/member", { waitUntil: "networkidle" });
  const card = page.locator(`[data-my-event="${entry.registrationId}"]`);
  await expect(card).toContainText("รอตรวจสิทธิ์ · ส่งสลิปแล้ว");
  await expect(card).toContainText("ส่งสลิปแล้ว ติดต่อเจ้าหน้าที่เพื่อยกเลิก");
  await expect(card.getByRole("button", { name: "ยกเลิกการสมัคร" })).toHaveCount(0);
  for (const place of [card, row(page, entry.registrationId)]) {
    await expect(place.getByRole("link", { name: "ดูรายละเอียดการแข่งขัน" })).toHaveAttribute("href", `/member/events/${entry.registrationId}`);
  }
  expect(await page.content()).not.toContain(entry.token);
  await look(page, "member");

  const show = page.getByRole("group", { name: "เลือกประเภทที่แสดง" });
  await show.getByRole("button", { name: "การเรียน" }).click();
  await expect(row(page, course.id)).toContainText(E2E.cohortTitle);
  await expect(row(page, entry.registrationId)).toHaveCount(0);
  await show.getByRole("button", { name: "การแข่งขัน" }).click();
  await expect(row(page, entry.registrationId)).toBeVisible();
  await expect(row(page, course.id)).toHaveCount(0);

  // The way to the entry's own page works for this person and nobody else.
  const address = `/api/member/entry/${entry.registrationId}`;
  await page.goto(address);
  await expect(page).toHaveURL(new RegExp(`/apply/entry/${entry.token}$`));
  await expect(page.locator("#membership")).toContainText("เป็นสมาชิกแล้ว");
  await context.close();
  for (const who of [other, admin]) {
    const visit = await onPhone(browser, who);
    expect((await visit.page.request.get(address, { maxRedirects: 0 })).status()).toBe(404);
    await visit.context.close();
  }
  expect((await request.get(address, { maxRedirects: 0 })).headers().location).toContain("/login");
});

test("sent back by staff: the reason stands on top of the member page, one press opens the entry", async ({ browser }) => {
  const reason = "เลขสมาชิกสมาคมไม่ครบ";
  await query("update public.event_entries set review_status = 'returned', review_reason = $2 where registration_id = $1", [entry.registrationId, reason]);
  const { context, page } = await onPhone(browser, entrant);
  await page.goto("/member");
  const todo = page.locator("#todo").getByRole("listitem").filter({ hasText: `แก้ไขใบสมัคร ${EVENT}` });
  await expect(todo).toContainText(reason);
  await todo.getByRole("link", { name: "แก้ไขใบสมัคร" }).click();
  await expect(page).toHaveURL(new RegExp(`/apply/entry/${entry.token}$`));
  await context.close();
});

test("who was selected joins the history once it is announced, not before", async ({ browser, page }) => {
  await withDb(async (db) => {
    const id = [entry.registrationId];
    await db.query("update public.event_entries set review_status = 'approved', review_reason = null where registration_id = $1", id);
    await db.query("update public.payment_records set status = 'approved' where event_registration_id = $1", id);
    await db.query("update public.event_registrations set status = 'paid' where id = $1", id);
    await db.query("insert into public.event_selections (registration_id, club_id, event_id, result) select id, club_id, event_id, 'selected' from public.event_registrations where id = $1", id);
    await db.query("update public.events set selection_enabled = true where id = $1", [eventId]);
  });
  const { context, page: mine } = await onPhone(browser, entrant);
  await mine.goto("/member");
  await signIn(page, admin);
  await page.goto(`/admin/members/${memberId}`);
  const lines = [row(mine, entry.registrationId), row(page, entry.registrationId)];
  for (const line of lines) {
    await expect(line).toContainText("ชำระเงินแล้ว");
    await expect(line).not.toContainText("ตัวจริง");
  }

  await query("update public.events set selection_published_at = now() where id = $1", [eventId]);
  await Promise.all([mine.reload(), page.reload()]);
  for (const line of lines) {
    await expect(line).toContainText("ประกาศผลแล้ว");
    await expect(line).toContainText("ตัวจริง");
  }
  await context.close();
});

test("signed up with one press before the event got its form: the slip goes in here, and the place can be given back", async ({ browser }) => {
  const { context, page } = await onPhone(browser, other);
  await page.goto("/member", { waitUntil: "networkidle" });
  const todo = page.locator("#todo").getByRole("listitem").filter({ hasText: `แนบสลิปค่าสมัคร ${OUTING}` });
  await expect(todo.getByRole("button", { name: "ส่งสลิป" })).toBeVisible();

  const card = page.locator(`[data-my-event="${outing.id}"]`);
  await card.getByRole("button", { name: "ยกเลิกการสมัคร" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "ยกเลิกการสมัคร" }).click();
  await expect(page.getByText("ยกเลิกการสมัครแล้ว")).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(row(page, outing.id)).toContainText("ยกเลิก");
  expect(await query("select status from public.event_registrations where id = $1", [outing.id])).toEqual([{ status: "cancelled" }]);
  // Still open, so it is offered again: on the form this time.
  await expect(page.locator(`[data-open-event="${outing.event_id}"]`).getByRole("link", { name: "กรอกใบสมัคร" })).toHaveAttribute("href", "/apply/e2e-outing");
  await context.close();
});
