import { randomUUID } from "node:crypto";

import { type Browser, expect, type Page } from "@playwright/test";

import { test } from "../support/browser";
import { enableEventModules, seedCompetition, seedCourse, seedEntry, seedEvent, seedGroup, seedMember, seedPayment, today } from "../support/events";
import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * A member's page of one competition. Somebody who entered on the form before joining the club finds
 * it as their own, from the check to the results and afterwards as history. An entry made with one
 * press has the same page and is paid on the member page. Nobody else gets in. Local database only.
 */

type Login = { email: string; id: string; password: string };

const EVENT = "คัดตัวนักกีฬา E2E";
const OUTING = "ออกรอบประจำเดือน E2E";
const MEETING = "พบกันที่คลับเฮาส์ 06:30 น.";

let admin: { email: string; password: string };
let entrant: Login;
let other: Login;
let clubId = "";
let eventId = "";
/** The entrant's own entry; the token opens it without a login, so it must not stand in the page. */
let entry: { ref: string; registrationId: string; token: string };
/** `other` signed up for the outing with one press. */
let pressedId = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    entrant = await createLogin("event-entrant");
    other = await createLogin("event-other");
    await enableEventModules(db, clubId);
    const { white } = await seedCourse(db, clubId);

    eventId = await seedEvent(db, clubId, { announcement: "## ก่อนวันแข่ง\n- แต่งกายตามระเบียบสนาม\n- ห้ามใช้กล้องวัดระยะ", courseTeeId: white, fee: 500, name: EVENT, requireAssociation: true });
    await db.query("update public.events set description = $2, includes = 'ค่ากรีนและแคดดี้' where id = $1", [eventId, MEETING]);
    entry = await seedEntry(db, eventId, { associationCode: "90001", code: "E2E-7001", first: "ธนา", last: "วงสวิง" });
    await seedPayment(db, clubId, entry.registrationId, { amount: 500 });
    // Joins the club afterwards with the same code and name: the entry becomes theirs by itself.
    await seedMember(db, clubId, { code: "E2E-7001", email: entrant.email, first: "ธนา", last: "วงสวิง", userId: entrant.id });

    const otherMember = await seedMember(db, clubId, { code: "E2E-7002", email: other.email, first: "ปิติ", last: "กรีนเรียบ", userId: other.id });
    const outingId = await seedEvent(db, clubId, { divisions: [], entryMode: "member", fee: 500, name: OUTING, slug: null });
    pressedId = (
      await db.query<{ id: string }>("insert into public.event_registrations (club_id, event_id, member_id, status) values ($1, $2, $3, 'pending_payment') returning id", [
        clubId,
        outingId,
        otherMember,
      ])
    ).rows[0].id;
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

async function signedIn(browser: Browser, who: { email: string; password: string }) {
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/(member|admin)/);
  return { context, page };
}

const change = (sql: string, id: string) => withDb((db) => db.query(sql, [id]));

/** The card that says where the entry stands and what to do now. */
const now = (page: Page) => page.locator("[data-entry-state]");
const headline = (page: Page) => now(page).getByRole("heading");

/** Nothing sticks out sideways on the narrowest phone; a picture when asked. */
async function look(page: Page, name: string) {
  await page.setViewportSize({ height: 812, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  await page.setViewportSize({ height: 812, width: 375 });
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/member-event-${name}-375.png` });
}

test("somebody who entered before joining the club sees the competition as their own", async ({ browser }) => {
  const { context, page } = await signedIn(browser, entrant);
  await page.goto(`/member/events/${entry.registrationId}`);
  await expect(page.getByRole("heading", { level: 1, name: EVENT })).toBeVisible();
  await expect(headline(page)).toHaveText("ชมรมกำลังตรวจใบสมัครและยอดเงิน");
  await expect(page.getByRole("heading", { exact: true, name: "ชำระเงิน" })).toBeVisible();
  expect(await page.content()).not.toContain(entry.token);

  // What the club wrote is folded, so that it does not push the rest down.
  await expect(page.getByText(MEETING)).toBeHidden();
  await page.locator("summary", { hasText: "รายละเอียดกิจกรรม" }).click();
  await expect(page.getByText(MEETING)).toBeVisible();
  await expect(page.getByText(entry.ref, { exact: true })).toBeVisible();
  await page.locator("summary", { hasText: "ประกาศจากชมรม" }).click();
  await expect(page.getByText("ห้ามใช้กล้องวัดระยะ")).toBeVisible();
  await expect(page.locator('[data-course-tee="ทีขาว"]')).toBeVisible();
  await look(page, "review");
  await context.close();
});

test("nobody else gets in: another member, staff, an address that does not exist, a visitor", async ({ browser }) => {
  // Staff may read every entry of the club, but this one is not theirs.
  for (const who of [other, admin]) {
    const { context, page } = await signedIn(browser, who);
    for (const id of [entry.registrationId, randomUUID(), "1"]) {
      await page.goto(`/member/events/${id}`);
      await expect(page.getByRole("heading", { name: "ไม่พบหน้านี้" })).toBeVisible();
      await expect(page.getByText(EVENT)).toHaveCount(0);
    }
    await context.close();
  }
  const visitor = await browser.newContext();
  const page = await visitor.newPage();
  await page.goto(`/member/events/${entry.registrationId}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await visitor.close();
});

test("sent back by staff: the reason, and one press to correct it", async ({ browser }) => {
  const reason = "เลขสมาชิกสมาคมไม่ครบ";
  await change(`update public.event_entries set review_status = 'returned', review_reason = '${reason}' where registration_id = $1`, entry.registrationId);
  const { context, page } = await signedIn(browser, entrant);
  await page.goto(`/member/events/${entry.registrationId}`);
  await expect(headline(page)).toHaveText("ชมรมขอให้แก้ไขใบสมัคร");
  await expect(now(page)).toContainText(reason);
  await now(page).getByRole("link", { name: "แก้ไขใบสมัคร" }).click();
  await expect(page).toHaveURL(/\/apply\/entry\//);
  await expect(page.getByText(reason).first()).toBeVisible();
  await context.close();
});

test("approved: the group shows once staff publish the pairings", async ({ browser }) => {
  await withDb(async (db) => {
    await db.query("update public.event_entries set review_status = 'approved', review_reason = null where registration_id = $1", [entry.registrationId]);
    await db.query("update public.payment_records set status = 'approved' where event_registration_id = $1", [entry.registrationId]);
    await db.query("update public.event_registrations set status = 'paid' where id = $1", [entry.registrationId]);
    await seedGroup(db, clubId, eventId, { no: 3, registrations: [entry.registrationId], startHole: 10, teeTime: "07:20" });
  });
  const { context, page } = await signedIn(browser, entrant);
  await page.goto(`/member/events/${entry.registrationId}`);
  // Staff are still moving people about.
  await expect(headline(page)).toHaveText("สมัครเรียบร้อย รอจัดก๊วน");
  await expect(page.getByText("07:20")).toHaveCount(0);

  await change("update public.events set pairing_published_at = now() where id = $1", eventId);
  await page.reload();
  await expect(headline(page)).toHaveText("จัดก๊วนแล้ว ก๊วน 3 ออกตัว 07:20 น.");
  await expect(now(page)).toContainText("เริ่มหลุม 10");
  await expect(page.locator("#group").getByRole("link")).toHaveAttribute("href", `/events/${eventId}/start-list`);
  await look(page, "ready");
  await page.setViewportSize({ height: 900, width: 1280 });
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/member-event-ready-1280.png` });
  await context.close();
});

test("on the day the one button leads to the score page", async ({ browser }) => {
  await change(`update public.events set event_date = ${today} where id = $1`, eventId);
  await withDb((db) => seedCompetition(db, clubId, eventId));
  const { context, page } = await signedIn(browser, entrant);
  await page.goto(`/member/events/${entry.registrationId}`);
  await expect(headline(page)).toHaveText("วันนี้ลงสกอร์ได้แล้ว");
  await look(page, "scoring");
  await now(page).getByRole("link", { name: "ลงสกอร์" }).click();
  await expect(page).toHaveURL(/\/member\/scoring/);
  await expect(page.locator(`[data-live-player="${entry.registrationId}"]`).first()).toBeVisible();

  // One person keeps score for the group: the others are told so.
  await withDb(async (db) => {
    const mate = await seedEntry(db, eventId, { associationCode: "90003", code: "E2E-7003", first: "มานพ", last: "ตีตรง" });
    const group = "select id from public.event_pairing_groups where event_id = $1";
    await db.query(`update public.event_registrations set status = 'paid', pairing_group_id = (${group}) where id = $2`, [eventId, mate.registrationId]);
    await db.query("update public.event_pairing_groups set scorer_registration_id = $2 where event_id = $1", [eventId, mate.registrationId]);
    await db.query("update public.competitions set scorer_mode = 'one' where event_id = $1", [eventId]);
  });
  await page.goto(`/member/events/${entry.registrationId}`);
  await expect(headline(page)).toHaveText("วันนี้แข่ง มีคนในก๊วนลงสกอร์ให้คุณ");
  await context.close();
});

test("the results, and afterwards the competition stays open as history", async ({ browser }) => {
  await change("update public.competitions set status = 'published', published_at = now() where event_id = $1", eventId);
  const { context, page } = await signedIn(browser, entrant);
  await page.goto(`/member/events/${entry.registrationId}`);
  await expect(headline(page)).toHaveText("ประกาศผลแล้ว");
  await expect(now(page).getByRole("link", { name: "ผลการแข่งขัน" })).toHaveAttribute("href", `/events/${eventId}/results`);
  await expect(now(page).getByRole("link", { name: "สถิติรายหลุม" })).toHaveAttribute("href", `/events/${eventId}/stats`);
  await look(page, "results");

  // Archived: the public pages are gone, the member's own page is not.
  await change("update public.events set status = 'archived', archived_at = now() where id = $1", eventId);
  await page.reload();
  await expect(headline(page)).toHaveText("ประกาศผลแล้ว");
  await expect(now(page)).toContainText("ชมรมเก็บกิจกรรมนี้เป็นประวัติแล้ว");
  await expect(now(page).getByRole("link")).toHaveCount(0);

  await change("update public.events set status = 'cancelled', archived_at = null where id = $1", eventId);
  await page.reload();
  await expect(headline(page)).toHaveText("กิจกรรมนี้ยกเลิกแล้ว");
  await expect(now(page)).toContainText("ชมรมจะคืนค่าสมัครที่โอนมาแล้ว");
  await context.close();
});

test("an entry made with one press has the same page, and is paid on the member page", async ({ browser }) => {
  const { context, page } = await signedIn(browser, other);
  await page.goto(`/member/events/${pressedId}`);
  await expect(page.getByRole("heading", { level: 1, name: OUTING })).toBeVisible();
  await expect(headline(page)).toHaveText("เหลือชำระค่าสมัคร 500 บาท");
  await look(page, "one-press");
  await now(page).getByRole("link", { name: "ไปแนบสลิป" }).click();
  await expect(page).toHaveURL(/\/member#todo$/);
  await expect(page.locator("#todo")).toContainText(OUTING);

  await withDb((db) => seedPayment(db, clubId, pressedId, { amount: 500 }));
  await page.goto(`/member/events/${pressedId}`);
  await expect(headline(page)).toHaveText("ได้รับสลิปแล้ว ชมรมกำลังตรวจยอดเงิน");

  // These outings have no "publish the pairings": the group shows as soon as it is set.
  await withDb(async (db) => {
    await db.query("update public.payment_records set status = 'approved' where event_registration_id = $1", [pressedId]);
    const outing = (await db.query<{ event_id: string }>("update public.event_registrations set status = 'paid' where id = $1 returning event_id", [pressedId])).rows[0].event_id;
    await seedGroup(db, clubId, outing, { no: 1, registrations: [pressedId], teeTime: "06:40" });
  });
  await page.reload();
  await expect(headline(page)).toHaveText("จัดก๊วนแล้ว ก๊วน 1 ออกตัว 06:40 น.");
  await context.close();
});
