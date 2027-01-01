import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type pg from "pg";
import sharp from "sharp";

import { BOT_CHECK_SCRIPT, test } from "../support/browser";
import { enableEventModules, type EntrySeed, seedEntry, seedEvent, seedMember, seedPayment } from "../support/events";
import { cleanup, createLogin, E2E, ensureClub, withDb } from "../support/local-db";
import { localStack } from "../support/local-env";
import { pickTime } from "../support/pickers";

/**
 * Entering a competition without an account (/apply/<link name>), on a phone: the details, the
 * club's announcement, the slip, then the entrant's own page with its number. And what people really
 * run into: a wrong field, the page reloaded while they were in the bank app, an announcement that
 * changed meanwhile, a full event, the same code twice, an entry sent back, and finding it again
 * weeks later. A signed-in member enters as themselves. Local database only.
 */

const NAME = "คัดตัวนักกีฬา E2E";
const LOOKUP = "https://example.test/lookup";
const ANNOUNCEMENT = ["# ก่อนสมัคร", ...Array.from({ length: 24 }, (_, index) => `${index + 1}. ข้อความทดสอบข้อที่ ${index + 1} ยาวพอให้ต้องเลื่อนอ่านบนโทรศัพท์ก่อนจะถึงข้อสุดท้าย`)].join("\n");
const ENTRY_PAGE = /\/apply\/entry\/[0-9a-f-]{36}/;

let member: { email: string; id: string; password: string };
let selectionId = "";
let windowId = "";
/** Entered earlier: with a slip that waits for the treasurer, and in the queue of the full event. */
let waiting: { ref: string; registrationId: string; token: string };
let queued: { ref: string; registrationId: string; token: string };

test.describe.configure({ mode: "serial" });
test.use({ viewport: { height: 780, width: 375 } });

/** cleanup() leaves the club's payment account and the slips in storage. */
async function reset(db: pg.Client) {
  await cleanup(db);
  const ofClub = "club_id in (select id from public.clubs where short_name = $1)";
  await db.query(`delete from public.club_payment_settings where ${ofClub}`, [E2E.clubShortName]);
  const slips = (await db.query<{ object_path: string }>(`delete from public.files where bucket = 'payment-proofs' and ${ofClub} returning object_path`, [E2E.clubShortName])).rows;
  if (!slips.length) return;
  const { apiUrl, secretKey } = localStack();
  await createClient(apiUrl, secretKey, { auth: { persistSession: false } })
    .storage.from("payment-proofs")
    .remove(slips.map((slip) => slip.object_path));
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await reset(db);
    const clubId = await ensureClub(db);
    await enableEventModules(db, clubId);
    await db.query("insert into public.club_payment_settings (club_id, account_name, bank_name, bank_account_no) values ($1, 'ชมรมทดสอบ E2E', 'ธนาคารกรุงไทย', '1112223334')", [clubId]);
    member = await createLogin("entry-member");
    await seedMember(db, clubId, { code: "E2E-8001", email: member.email, first: "สมชาติ", last: "ลมทะเล", phone: "0817778888", userId: member.id });

    selectionId = await seedEvent(db, clubId, { announcement: ANNOUNCEMENT, capacity: 20, fee: 500, name: NAME, requireAssociation: true });
    await db.query("update public.events set association_lookup_url = $2 where id = $1", [selectionId, LOOKUP]);
    waiting = await seedEntry(db, selectionId, { associationCode: "55500", code: "E2E-8002", first: "มานพ", last: "ภูผา", phone: "0899990000" });
    await seedPayment(db, clubId, waiting.registrationId, { amount: 500 });

    const fullId = await seedEvent(db, clubId, { capacity: 1, fee: 500, name: "รายการที่เต็มแล้ว E2E", slug: "e2e-full" });
    await seedEntry(db, fullId, { code: "E2E-8003", first: "วันดี", last: "มีที่นั่ง" });
    queued = await seedEntry(db, fullId, { code: "E2E-8004", first: "นภา", last: "รอคิว" });

    await seedEvent(db, clubId, { entryMode: "form_members", name: "รายการของสมาชิก E2E", slug: "e2e-members" });
    windowId = await seedEvent(db, clubId, { name: "รายการยังไม่เปิด E2E", slug: "e2e-window" });
  });
});

test.afterAll(async () => {
  await withDb(reset);
});

const query = <T extends Record<string, unknown>>(sql: string, values: unknown[] = []) => withDb(async (db) => (await db.query<T>(sql, values)).rows);

/** Waits until the page answers: what is typed or pressed before that is lost. */
const open = (page: Page, address: string) => page.goto(address, { waitUntil: "networkidle" });
const field = (page: Page, name: string) => page.locator(`#entry-field-${name}-input`);
const press = (page: Page, name: string) => page.getByRole("button", { exact: true, name }).click();
const step = (page: Page, title: string) => expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
const steps = (page: Page) => page.getByRole("navigation", { name: "ขั้นตอนการสมัคร" }).getByRole("listitem");
const problem = (page: Page, text: string) => expect(page.getByRole("alert").filter({ hasText: text }).first()).toBeVisible();
const now = (page: Page, situation: string) => expect(page.locator(`[data-entry-now="${situation}"]`)).toBeVisible();

async function fillPerson(page: Page, person: EntrySeed) {
  await field(page, "employee_code").fill(person.code);
  await field(page, "first_name").fill(person.first);
  await field(page, "last_name").fill(person.last);
  await field(page, "phone").fill(person.phone ?? "0812345678");
  await field(page, "association_code").fill(person.associationCode ?? "");
  await page.getByRole("radio", { name: person.division ?? "ชาย" }).check();
}

async function readToTheEnd(page: Page) {
  await page.getByText("จบประกาศ", { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByText("อ่านถึงข้อสุดท้ายแล้ว")).toBeVisible();
}

const tick = (page: Page) => page.getByRole("checkbox", { name: /รับทราบ/ });

const slipPreview = (page: Page) => page.getByAltText("ตัวอย่างไฟล์ที่เลือก");

/** Every colour is another picture, because one slip pays for one entry. */
async function attachSlip(page: Page, background: string) {
  const buffer = await sharp({ create: { background, channels: 3, height: 320, width: 240 } })
    .png()
    .toBuffer();
  await page.locator('input[type="file"][name="slip"]').setInputFiles({ buffer, mimeType: "image/png", name: "slip.png" });
  await expect(slipPreview(page)).toBeVisible();
}

/** Nothing sticks out sideways on the narrowest phone; pictures when asked. */
async function look(page: Page, name: string, { desktop = false } = {}) {
  await page.setViewportSize({ height: 780, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  const shots = process.env.E2E_SHOTS;
  if (shots && desktop) {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.screenshot({ fullPage: true, path: `${shots}/entry-${name}-1280.png` });
  }
  await page.setViewportSize({ height: 780, width: 375 });
  if (shots) await page.screenshot({ fullPage: true, path: `${shots}/entry-${name}-375.png` });
}

test("details, announcement, slip, send: each step asks for what is missing and keeps what was typed", async ({ page }) => {
  await open(page, "/apply/e2e-selection");
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  await expect(page.getByText("ค่าสมัคร 500 บาท").first()).toBeVisible();
  await expect(page.getByText("รับ 20 คน · เหลือ 19 ที่")).toBeVisible();
  await step(page, "ข้อมูลผู้สมัคร");
  await expect(steps(page)).toHaveCount(4);
  await look(page, "person", { desktop: true });

  // Nothing filled in: every field says so and the first one has the cursor.
  await press(page, "ถัดไป");
  await problem(page, "ตรวจข้อมูล 6 ช่อง");
  await expect(field(page, "employee_code")).toBeFocused();
  const lookup = page.getByRole("link", { name: /ค้นหาหมายเลขสมาชิก/ });
  await expect(lookup).toHaveAttribute("href", LOOKUP);
  await expect(lookup).toHaveAttribute("target", "_blank");

  // One wrong field: the others stay as they are.
  await fillPerson(page, { associationCode: "55501", code: "e2e-8101", first: "สมหมาย", last: "ทดสอบสมัคร", phone: "08123" });
  await press(page, "ถัดไป");
  await expect(page.locator("#entry-field-phone")).toContainText("กรอกเบอร์โทรให้ครบ");
  await expect(field(page, "phone")).toBeFocused();
  await expect(field(page, "first_name")).toHaveValue("สมหมาย");
  await expect(page.getByRole("radio", { name: "ชาย" })).toBeChecked();
  await field(page, "phone").fill("081 234-5678");
  await press(page, "ถัดไป");

  await step(page, "ประกาศจากชมรม");
  await expect(page.getByText("เลื่อนอ่านให้ถึงคำว่า “จบประกาศ” ก่อนติ๊กรับทราบ")).toBeAttached();
  await readToTheEnd(page);
  await press(page, "ถัดไป");
  await problem(page, "ยังไม่ได้ติ๊กช่องรับทราบ");
  await tick(page).check();
  await look(page, "announcement");
  await press(page, "ถัดไป");

  // The phone drops the page while they are in the bank app.
  await step(page, "ชำระค่าสมัคร");
  await page.reload({ waitUntil: "networkidle" });
  await step(page, "ชำระค่าสมัคร");
  await expect(page.getByText("111-2-22333-4")).toBeVisible();
  await press(page, "ถัดไป");
  await expect(page.locator("#entry-field-slip")).toContainText("แนบสลิปโอนเงินก่อนส่ง");
  await attachSlip(page, "#2f6f4f");
  await expect(field(page, "payerName")).toHaveValue("สมหมาย ทดสอบสมัคร");
  await press(page, "ถัดไป");
  await expect(page.locator("#entry-field-transferredTime")).toContainText("เลือกเวลาที่โอน");
  await pickTime(page, "เวลาที่โอน", "00:00");
  await look(page, "pay");
  await press(page, "ถัดไป");

  await step(page, "ตรวจและส่งใบสมัคร");
  await expect(page.getByText("E2E-8101")).toBeVisible();
  await look(page, "confirm");
  await press(page, "ส่งใบสมัคร");
  await expect(page).toHaveURL(ENTRY_PAGE);
  await expect(page.getByText("ส่งใบสมัครแล้ว", { exact: true })).toBeVisible();
  await now(page, "review");
  const ref = (await page.locator("[data-entry-ref]").innerText()).trim();
  expect(ref).toMatch(/^[2-9A-Z]{6}$/);
  await look(page, "own-page", { desktop: true });

  // What they agreed to can be read again, weeks later too.
  await page.getByText("ประกาศจากชมรม").click();
  await expect(page.getByText("ข้อความทดสอบข้อที่ 24")).toBeVisible();
  await expect(page.getByRole("link", { name: "ดูหน้ากิจกรรม" })).toHaveAttribute("href", `/events/${selectionId}`);

  // The link is the key to the entry, so it does not travel with the page.
  await expect(page.locator('meta[name="referrer"][content="strict-origin"]').first()).toBeAttached();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();

  const [entry] = await query(
    `select n.ref, n.phone, n.terms_version, n.review_status, r.status, p.status as payment, p.payer_name, p.amount::int as amount, p.slip_file_id is not null as has_slip
     from public.event_entries n join public.event_registrations r on r.id = n.registration_id left join public.payment_records p on p.event_registration_id = r.id
     where n.employee_code = 'E2E-8101'`,
  );
  expect(entry).toEqual({
    amount: 500, has_slip: true, payer_name: "สมหมาย ทดสอบสมัคร", payment: "review", phone: "0812345678", ref, review_status: "waiting", status: "pending_review", terms_version: 1,
  });

  // The shared link opened again on this phone: already entered, and nothing of it left in the form.
  await open(page, "/apply/e2e-selection");
  await expect(page.getByText(`เครื่องนี้ส่งใบสมัครรายการนี้แล้ว เลขที่ ${ref}`)).toBeVisible();
  await expect(field(page, "first_name")).toHaveValue("");
});

test("an announcement that changed meanwhile is read and ticked again; the slip stays", async ({ page }) => {
  await open(page, "/apply/e2e-selection");
  await fillPerson(page, { associationCode: "55502", code: "E2E-8102", first: "กมล", last: "ไม่รีบ" });
  await press(page, "ถัดไป");
  await readToTheEnd(page);
  await tick(page).check();
  await press(page, "ถัดไป");
  await step(page, "ชำระค่าสมัคร");
  await query("update public.events set entry_terms = entry_terms || E'\\n25. ข้อที่เพิ่งเพิ่ม' where id = $1", [selectionId]);
  await attachSlip(page, "#7a4f9a");
  await pickTime(page, "เวลาที่โอน", "00:00");
  await press(page, "ถัดไป");
  await step(page, "ตรวจและส่งใบสมัคร");
  await press(page, "ส่งใบสมัคร");

  await step(page, "ประกาศจากชมรม");
  await expect(page.getByText("ประกาศเพิ่งถูกแก้ไข อ่านและกดรับทราบอีกครั้ง").first()).toBeVisible();
  await expect(page.getByText("ข้อที่เพิ่งเพิ่ม")).toBeAttached();
  await expect(tick(page)).not.toBeChecked();
  expect(await query("select 1 from public.event_entries where employee_code = 'E2E-8102'")).toEqual([]);

  await readToTheEnd(page);
  await tick(page).check();
  await press(page, "ถัดไป");
  await expect(slipPreview(page)).toBeVisible();
  await press(page, "ถัดไป");
  await press(page, "ส่งใบสมัคร");
  await expect(page).toHaveURL(ENTRY_PAGE);
  await now(page, "review");
  expect(await query("select terms_version from public.event_entries where employee_code = 'E2E-8102'")).toEqual([{ terms_version: 2 }]);
});

test("the answer gets lost on a weak signal: pressing again opens the entry that was sent", async ({ page }) => {
  await open(page, "/apply/e2e-selection");
  await fillPerson(page, { associationCode: "55504", code: "E2E-8104", first: "สายใจ", last: "เน็ตหลุด" });
  await press(page, "ถัดไป");
  await readToTheEnd(page);
  await tick(page).check();
  await press(page, "ถัดไป");
  await attachSlip(page, "#b0562a");
  await pickTime(page, "เวลาที่โอน", "00:00");
  await press(page, "ถัดไป");
  await step(page, "ตรวจและส่งใบสมัคร");
  // The script of the bot check does not load: that press fails, and the next one asks for the script again.
  await page.route(BOT_CHECK_SCRIPT, (route) => route.abort(), { times: 1 });
  await press(page, "ส่งใบสมัคร");
  await problem(page, "ส่งไม่สำเร็จ ข้อมูลที่กรอกยังอยู่");
  expect(await query("select 1 from public.event_entries where employee_code = 'E2E-8104'")).toEqual([]);
  // The server gets the entry; the phone never hears back.
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (...request) => {
      window.fetch = real;
      await real(...request);
      throw new TypeError("Failed to fetch");
    };
  });
  await press(page, "ส่งใบสมัคร");
  await problem(page, "ส่งไม่สำเร็จ ข้อมูลที่กรอกยังอยู่");
  await press(page, "ส่งใบสมัคร");
  await expect(page).toHaveURL(ENTRY_PAGE);
  await now(page, "review");
  expect(
    await query("select count(*)::int as entries, count(p.id)::int as slips from public.event_entries n left join public.payment_records p on p.event_registration_id = n.registration_id where n.employee_code = 'E2E-8104'"),
  ).toEqual([{ entries: 1, slips: 1 }]);
});

test("a full event takes the entry into the queue without asking for money, and the same code only once", async ({ page }) => {
  const person = { code: "E2E-8103", first: "ปรีชา", last: "มาช้า" };
  await open(page, "/apply/e2e-full");
  await expect(page.getByText("ที่นั่งเต็มแล้ว สมัครตอนนี้เข้าคิวสำรอง")).toBeVisible();
  await expect(steps(page)).toHaveCount(2);
  await fillPerson(page, person);
  await press(page, "ถัดไป");
  await expect(page.getByText("ที่นั่งเต็มแล้ว ใบสมัครนี้จะเข้าคิวสำรอง")).toBeVisible();
  await press(page, "ส่งใบสมัคร");
  await expect(page).toHaveURL(ENTRY_PAGE);
  await now(page, "waitlist");
  await expect(page.getByRole("heading", { name: "คิวสำรอง ลำดับที่ 2" })).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await look(page, "queue");

  // Exactly the same details would open the entry just made; anything else with that code is refused.
  await open(page, "/apply/e2e-full");
  await fillPerson(page, { ...person, phone: "0898765432" });
  await press(page, "ถัดไป");
  await press(page, "ส่งใบสมัคร");
  await problem(page, "รหัสพนักงานนี้สมัครกิจกรรมนี้แล้ว");
  await page.getByRole("alert").getByRole("link", { name: "ดูสถานะใบสมัคร" }).click();
  await expect(page).toHaveURL("/apply");
  expect(await query("select status from public.event_registrations r join public.event_entries n on n.registration_id = r.id where n.employee_code = 'E2E-8103'")).toEqual([{ status: "waitlist" }]);
});

test("weeks later on another phone: the number and the phone open the entry again", async ({ page }) => {
  await open(page, "/apply");
  await look(page, "lookup", { desktop: true });
  // Typed from a note: small letters, a dash, spaces.
  const sloppy = `${waiting.ref.slice(0, 3)}-${waiting.ref.slice(3)} `.toLowerCase();
  await page.getByLabel("เลขที่ใบสมัคร").fill(sloppy);
  await page.getByLabel("เบอร์โทร").fill("0811111111");
  await press(page, "ดูใบสมัคร");
  await problem(page, "ไม่พบใบสมัคร ตรวจเลขที่ใบสมัครและเบอร์โทรอีกครั้ง");
  await expect(page.getByLabel("เลขที่ใบสมัคร")).toHaveValue(sloppy);

  await page.getByLabel("เบอร์โทร").fill("089 999-0000");
  await press(page, "ดูใบสมัคร");
  await expect(page).toHaveURL(`/apply/entry/${waiting.token}`);
  await expect(page.locator("[data-entry-ref]")).toHaveText(waiting.ref);
  // Staff changed the announcement since (the test before this one).
  await expect(page.getByText("แก้ไขหลังจากคุณสมัคร")).toBeVisible();

  await page.goto("/apply/entry/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "ไม่พบใบสมัครนี้" })).toBeVisible();
});

test("sent back by staff: the reason, the correction, checked again", async ({ page }) => {
  const reason = "เลขสมาชิกสมาคมไม่ครบ";
  await query("update public.event_entries set review_status = 'returned', review_reason = $2 where registration_id = $1", [waiting.registrationId, reason]);
  await open(page, `/apply/entry/${waiting.token}`);
  await now(page, "returned");
  await expect(page.getByText(reason)).toBeVisible();
  await look(page, "sent-back");

  await field(page, "association_code").fill("");
  await press(page, "ส่งใบสมัครที่แก้ไขแล้ว");
  await expect(page.locator("#entry-field-association_code")).toContainText("กรอกเลขสมาชิกสมาคมสโมสร");
  await expect(field(page, "association_code")).toBeFocused();
  await field(page, "association_code").fill("55509");
  await press(page, "ส่งใบสมัครที่แก้ไขแล้ว");
  await expect(page.getByText("ส่งใบสมัครที่แก้ไขแล้ว เจ้าหน้าที่จะตรวจอีกครั้ง")).toBeVisible();
  await now(page, "review");
  await expect(page.locator("#entry")).toContainText("55509");
  // The club holds their money, so staff take the entry back.
  await expect(page.getByRole("button", { name: "ถอนใบสมัคร" })).toHaveCount(0);
});

test("withdrawing asks first, and the seat is free again", async ({ page }) => {
  await open(page, `/apply/entry/${queued.token}`);
  await now(page, "waitlist");
  await press(page, "ถอนใบสมัคร");
  await page.getByRole("dialog", { name: "ถอนใบสมัครนี้" }).getByRole("button", { name: "ถอนใบสมัคร" }).click();
  await now(page, "withdrawn");
  await expect(page.getByRole("link", { name: "สมัครใหม่" })).toHaveAttribute("href", "/apply/e2e-full");
  expect(await query("select status from public.event_registrations where id = $1", [queued.registrationId])).toEqual([{ status: "cancelled" }]);
});

test("a member signs in on the way, enters as themselves, and can enter somebody else", async ({ page }) => {
  await open(page, "/apply/e2e-members");
  await step(page, "เข้าสู่ระบบก่อนสมัคร");
  await page.getByRole("link", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await page.locator('form input[name="email"]').fill(member.email);
  await page.locator('form input[name="password"]').fill(member.password);
  await press(page, "เข้าสู่ระบบ");
  await expect(page).toHaveURL("/apply/e2e-members");

  // Name and code come from the club's record and cannot be typed over.
  await expect(page.getByText("สมชาติ ลมทะเล")).toBeVisible();
  await expect(field(page, "first_name")).toHaveCount(0);
  await expect(field(page, "phone")).toHaveValue("0817778888");
  await page.getByRole("radio", { name: "ชาย" }).check();
  await look(page, "member");
  await press(page, "ถัดไป");
  await press(page, "ส่งใบสมัคร");
  await expect(page).toHaveURL(ENTRY_PAGE);
  await now(page, "draw");
  expect(await query("select n.link_method, r.member_id is not null as linked from public.event_entries n join public.event_registrations r on r.id = n.registration_id where n.employee_code = 'E2E-8001'")).toEqual([
    { link_method: "signed_in", linked: true },
  ]);
  await open(page, "/apply/e2e-members");
  await step(page, "คุณสมัครรายการนี้แล้ว");

  await open(page, "/apply/e2e-selection");
  await expect(page.getByText("สมชาติ ลมทะเล")).toBeVisible();
  await page.getByRole("link", { name: "สมัครให้คนอื่น" }).click();
  await expect(field(page, "first_name")).toHaveValue("");
});

test("before opening, after closing, a wrong link", async ({ page }) => {
  await query("update public.events set entry_open_at = now() + interval '2 days' where id = $1", [windowId]);
  await page.goto("/apply/e2e-window");
  await step(page, "ยังไม่เปิดรับสมัคร");
  await look(page, "not-open");
  await page.goto(`/events/${windowId}`);
  await expect(page.getByText("ยังไม่เปิดรับสมัคร")).toBeVisible();
  await expect(page.getByRole("link", { exact: true, name: "สมัคร" })).toHaveCount(0);

  await query("update public.events set entry_open_at = null, entry_close_at = now() - interval '1 minute' where id = $1", [windowId]);
  await page.goto("/apply/e2e-window");
  await step(page, "ปิดรับสมัครแล้ว");
  await expect(page.getByRole("link", { name: "ดูสถานะใบสมัคร" })).toHaveAttribute("href", "/apply");

  expect((await page.goto("/apply/e2e-nothing-here"))?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "ไม่พบหน้าสมัครนี้" })).toBeVisible();
});

test("the event page leads to the form, and both links have a preview picture", async ({ page }) => {
  for (const address of [`/events/${selectionId}`, "/apply/e2e-selection"]) {
    await page.goto(address);
    const picture = new URL((await page.locator('meta[property="og:image"]').getAttribute("content"))!);
    const answer = await page.request.get(picture.pathname + picture.search);
    expect(answer.headers()["content-type"], address).toBe("image/png");
  }
  await page.goto(`/events/${selectionId}`);
  await expect(page.getByText("ชาย / หญิง")).toBeVisible();
  await expect(page.getByRole("link", { name: "ดูสถานะใบสมัคร" })).toHaveAttribute("href", "/apply");
  await look(page, "event-page", { desktop: true });
  await page.getByRole("link", { exact: true, name: "สมัคร" }).click();
  await expect(page).toHaveURL("/apply/e2e-selection");
  await step(page, "ข้อมูลผู้สมัคร");
});
