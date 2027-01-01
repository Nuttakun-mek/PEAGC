import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type pg from "pg";
import sharp from "sharp";

import { test } from "../support/browser";
import { enableEventModules, type EntrySeed, seedCourse, seedEntry, seedEvent, seedPayment, today } from "../support/events";
import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { localStack } from "../support/local-env";
import { pickDate } from "../support/pickers";

/**
 * Staff and a competition with a sign-up form. Setting it up on one page, with what people really
 * run into: a link name that is taken, a mistake in a folded part, a fee without an account to send
 * it to. Then the review desk: the person and the slip approved in one press, everybody who matches
 * together, sending back, turning down, a typo put right, somebody who signed up by phone, money
 * that has to go back. The check-in desk on a phone, the lists for Excel, and erasing personal data
 * after the event. Local database only.
 */

const SETUP = "คัดตัวนักกีฬา E2E ตั้งใหม่";
const DESK = "คัดตัวนักกีฬา E2E";
const LOOKUP = "https://example.test/lookup";

const person = (code: string, first: string, last: string, no: number): EntrySeed => ({ associationCode: `7100${no}`, code: `E2E-A-${code}`, first, last, phone: `089000100${no}` });

/** Invented people, in the order they signed up. */
const people = {
  nop: person("NOP", "นพดล", "ทุ่งหญ้า", 1), // matches the association's list, slip over the right amount
  ploy: person("PLOY", "พลอย", "ดาวเรือง", 2), // matches, but the slip is 200 baht short
  pim: person("PIM", "พิมพ์", "ริมน้ำ", 3), // matches, no slip yet
  suda: person("SUDA", "สุดา", "ฟ้าคราม", 4), // another last name in the list
  korn: person("KORM", "กร", "เนินทราย", 5), // typed M for N, so nobody has this code
};
type Key = keyof typeof people;

/** The association's list: the same people, with the right name and code. */
const directory = [people.nop, people.ploy, people.pim, { ...people.suda, last: "ฟ้าใส" }, { ...people.korn, code: "E2E-A-KORN" }, person("TIDA", "ธิดา", "ลำธาร", 6)];

let admin: { email: string; password: string };
let committee: { email: string; id: string; password: string };
let clubId = "";
let tees: { red: string; white: string };
let setupId = "";
let deskId = "";
let dayId = "";
const entries = {} as Record<Key, { ref: string; registrationId: string; token: string }>;

test.describe.configure({ mode: "serial" });
test.use({ viewport: { height: 900, width: 1280 } });

/** The picture behind a payment: an amount is only approved with a slip to look at. cleanup() takes it away again. */
async function attachSlip(db: pg.Client, paymentId: string) {
  const picture = await sharp({ create: { background: "#dbeafe", channels: 3, height: 320, width: 240 } }).png().toBuffer();
  const path = `event/e2e/${paymentId}.png`;
  const { apiUrl, secretKey } = localStack();
  const { error } = await createClient(apiUrl, secretKey, { auth: { persistSession: false } }).storage.from("payment-proofs").upload(path, picture, { contentType: "image/png" });
  if (error) throw error;
  const file = await db.query("insert into public.files (club_id, bucket, object_path, category, mime_type) values ($1, 'payment-proofs', $2, 'payment_proof', 'image/png') returning id", [clubId, path]);
  await db.query("update public.payment_records set slip_file_id = $2 where id = $1", [paymentId, file.rows[0].id]);
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    committee = await createLogin("committee");
    await db.query("insert into public.profiles (id, display_name) values ($1, 'กรรมการทดสอบ E2E') on conflict (id) do nothing", [committee.id]);
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'committee')", [clubId, committee.id]);
    await enableEventModules(db, clubId);
    tees = await seedCourse(db, clubId);
    for (const { associationCode, code, first, last } of directory) {
      await db.query("insert into public.employee_directory (club_id, employee_code, full_name, first_name, last_name, association_member_code) values ($1, $2, $3, $4, $5, $6)", [
        clubId,
        code,
        `${first} ${last}`,
        first,
        last,
        associationCode,
      ]);
    }
    deskId = await seedEvent(db, clubId, { fee: 500, name: DESK, requireAssociation: true, requireClubMember: true, slug: "e2e-desk" });
    for (const key of Object.keys(people) as Key[]) entries[key] = await seedEntry(db, deskId, people[key]);
    await attachSlip(db, await seedPayment(db, clubId, entries.nop.registrationId, { amount: 500 }));
    await seedPayment(db, clubId, entries.ploy.registrationId, { amount: 300 });
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

const one = <T extends pg.QueryResultRow>(sql: string, values: unknown[] = []) => withDb(async (db) => (await db.query<T>(sql, values)).rows[0]);

/** Seat, check and money of one entry as the database has them. */
const stateOf = (key: Key) =>
  one(
    `select r.status, n.review_status as review, (select p.status from public.payment_records p where p.event_registration_id = r.id order by p.created_at desc limit 1) as payment
     from public.event_registrations r join public.event_entries n on n.registration_id = r.id where r.id = $1`,
    [entries[key].registrationId],
  );

/** Waits until the page answers: what is typed or pressed before that is lost. */
const open = (page: Page, address: string) => page.goto(address, { waitUntil: "networkidle" });

async function signIn(page: Page, who: { email: string; password: string }, address: string) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
  await open(page, address);
}

async function onPhone(browser: Browser) {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 812, width: 375 } });
  return { context, page: await context.newPage() };
}

const press = (scope: Locator | Page, name: string) => scope.getByRole("button", { exact: true, name }).click();
/** What the page answers to the press before. */
const says = (page: Page, text: string) => expect(page.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first()).toBeVisible();

/** Reads what the app's own dialog says and answers it. */
async function confirm(page: Page, label: string, message = "") {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(message);
  await press(dialog, label);
}

const input = (page: Page, name: string) => page.locator(`form [name="${name}"]`);
/** The folded part of "การรับสมัคร". */
const moreOfSignup = (page: Page) => page.locator("#setup-entry summary").filter({ hasText: "ตั้งค่าเพิ่มเติม" });
const nextStep = (page: Page) => page.locator("[data-next-step]");
const view = (page: Page, label: string) => page.getByRole("group", { name: "มุมมองรายชื่อ" }).getByRole("button", { name: new RegExp(`^${label}`) });
const row = (page: Page, key: Key) => page.locator(`[data-entry="${entries[key].registrationId}"]`);
const toggle = (page: Page, key: Key) => row(page, key).locator("[aria-expanded]").first();

/** Opens an entry of the list; the desk may have opened it already. */
async function openEntry(page: Page, key: Key) {
  if ((await toggle(page, key).getAttribute("aria-expanded")) === "false") await toggle(page, key).click();
  await expect(toggle(page, key)).toHaveAttribute("aria-expanded", "true");
  return row(page, key);
}

/** Nothing sticks out on the narrowest phone; with E2E_SHOTS also a phone and a desktop picture. */
async function lookAt(page: Page, name: string) {
  await page.setViewportSize({ height: 740, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: sideways scrolling at 360 px`).toBeLessThanOrEqual(0);
  for (const [width, height] of [[375, 812], [1280, 900]]) {
    await page.setViewportSize({ height, width });
    if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/event-admin-${name}-${width}.png` });
  }
}

test("a competition is set up on one page, and a refusal loses nothing that was typed", async ({ page }) => {
  const { date } = await one<{ date: string }>(`select to_char(${today} + 10, 'YYYY-MM-DD') as date`);
  await signIn(page, admin, "/admin/events");
  await page.getByRole("link", { exact: true, name: "สร้างกิจกรรม" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "สร้างกิจกรรม" })).toBeVisible();

  await input(page, "name").fill(SETUP);
  await input(page, "eventType").selectOption("tournament");
  await pickDate(page, "วันที่", date);
  await page.getByRole("radio", { name: /ทุกคนที่มีลิงก์/ }).check();
  // A name for the link is suggested. The one typed instead belongs to another event.
  const address = page.locator("[data-entry-address]");
  await expect(address).toHaveText(/\/apply\/selection-[a-z]{3}-\d{4}$/);
  await input(page, "entrySlug").fill("E2E Desk");
  await expect(address).toHaveText(/\/apply\/e2e-desk$/);
  await input(page, "entryTerms").fill("# ก่อนแข่ง\n1. มาถึงก่อนเวลา 45 นาที");
  await expect(page.locator("#setup-entry").getByRole("heading", { name: "ก่อนแข่ง" })).toBeVisible();

  await input(page, "memberPrice").fill("500");
  await input(page, "capacity").fill("24");
  await expect(page.locator("#setup-fee")).toContainText("ชมรมยังไม่ได้ตั้งบัญชีรับเงิน");
  // The course brings the venue and the red tee for women along.
  await input(page, "courseTeeId").selectOption(tees.white);
  await expect(input(page, "venue")).toHaveValue("สนามทดสอบ E2E");
  await expect(page.getByRole("group", { name: "ทีของแต่ละประเภท" }).getByLabel("หญิง")).toHaveValue(tees.red);

  // A mistake in a folded part: it unfolds, with the cursor in the field.
  await moreOfSignup(page).click();
  await input(page, "lookupUrl").fill("http://example.test/lookup");
  await moreOfSignup(page).click();
  await press(page, "สร้างกิจกรรม");
  await expect(page.locator("#lookupUrl-wrong")).toHaveText("วางลิงก์ทั้งบรรทัด ขึ้นต้นด้วย https://");
  await expect(input(page, "lookupUrl")).toBeFocused();
  await input(page, "lookupUrl").fill(LOOKUP);

  await press(page, "สร้างกิจกรรม");
  await expect(page.locator("#entrySlug-wrong")).toContainText("ชื่อลิงก์นี้ถูกใช้แล้ว");
  await expect(input(page, "entrySlug")).toBeFocused();
  await expect(input(page, "name")).toHaveValue(SETUP);
  await expect(input(page, "entryTerms")).toHaveValue(/มาถึงก่อนเวลา 45 นาที/);
  await expect(input(page, "memberPrice")).toHaveValue("500");
  await lookAt(page, "setup");

  await input(page, "entrySlug").fill("e2e-setup");
  await press(page, "สร้างกิจกรรม");
  await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]{36}/);
  setupId = new URL(page.url()).pathname.split("/")[3];
  await says(page, "สร้างกิจกรรมแล้ว");
  await expect(page.getByRole("heading", { level: 1, name: SETUP })).toBeVisible();
  expect(
    await one(
      `select status, entry_mode, entry_slug, to_char(event_date, 'YYYY-MM-DD') as date, member_price::int as fee, capacity, entry_divisions, division_tees, course_tee_id,
         association_lookup_url, require_association, slip_with_entry, entry_terms_scroll, entry_terms
       from public.events where id = $1`,
      [setupId],
    ),
  ).toEqual({
    association_lookup_url: LOOKUP,
    capacity: 24,
    course_tee_id: tees.white,
    date,
    division_tees: { หญิง: tees.red },
    entry_divisions: ["ชาย", "หญิง"],
    entry_mode: "form_public",
    entry_slug: "e2e-setup",
    entry_terms: "# ก่อนแข่ง\n1. มาถึงก่อนเวลา 45 นาที",
    entry_terms_scroll: true,
    fee: 500,
    require_association: true,
    slip_with_entry: true,
    status: "draft",
  });
});

test("the sign-up opens once there is an account the fee can be sent to", async ({ browser, page }) => {
  await signIn(page, admin, `/admin/events/${setupId}`);
  await expect(nextStep(page)).toContainText("ยังไม่ตั้งบัญชีรับเงิน");
  await expect(nextStep(page).getByRole("link", { name: "ตั้งบัญชีรับเงิน" })).toHaveAttribute("href", "/admin/payments/settings");
  await press(page, "เปิดรับสมัครตอนนี้");
  await says(page, "ยังเปิดรับสมัครไม่ได้ ชมรมยังไม่ได้ตั้งบัญชีรับเงิน");
  expect(await one("select status from public.events where id = $1", [setupId])).toEqual({ status: "draft" });

  await withDb((db) =>
    db.query("insert into public.club_payment_settings (club_id, account_name, bank_name, bank_account_no) values ($1, 'ชมรมทดสอบ E2E', 'ธนาคารกรุงไทย', '1112223334')", [clubId]),
  );
  await open(page, `/admin/events/${setupId}`);
  await expect(nextStep(page)).toContainText("พร้อมเปิดรับสมัคร");
  await press(nextStep(page), "เปิดรับสมัคร");
  await says(page, "เปิดรับสมัครแล้ว ส่งลิงก์ให้ผู้สมัครได้เลย");
  await expect(nextStep(page).getByRole("button", { name: "คัดลอกลิงก์รับสมัคร" })).toBeVisible();
  await expect(page.locator("[data-signup-address]")).toHaveText(/\/apply\/e2e-setup$/);
  await page.getByText("QR สำหรับโปสเตอร์หรือกลุ่มแชต").click();
  await expect(page.getByRole("link", { name: "บันทึกรูป QR" })).toHaveAttribute("download", "qr-e2e-setup.png");
  await lookAt(page, "overview");

  // Somebody with the link and no account finds the form.
  const entrant = await onPhone(browser);
  await open(entrant.page, "/apply/e2e-setup");
  await expect(entrant.page.getByRole("heading", { level: 1, name: SETUP })).toBeVisible();
  await entrant.context.close();

  await press(page, "ปิดรับสมัคร");
  await says(page, "ปิดรับสมัครแล้ว เปิดใหม่ได้ทุกเมื่อ");
  expect(await one("select status from public.events where id = $1", [setupId])).toEqual({ status: "closed" });
});

test("a division with people in it: removing it says what happens, another name takes them along", async ({ page }) => {
  const seeded = await withDb(async (db) => {
    const eventId = await seedEvent(db, clubId, { name: "รายการเปลี่ยนประเภท E2E", slug: "e2e-divisions" });
    return { eventId, ...(await seedEntry(db, eventId, { ...people.pim, division: "หญิง" })) };
  });
  await signIn(page, admin, `/admin/events?edit=${seeded.eventId}`);
  const signup = page.locator("#setup-entry");
  await moreOfSignup(page).click();
  await press(signup, "เอาประเภท หญิง ออก");
  await expect(signup).toContainText("1 คนยังอยู่ในรายชื่อ แต่ตารางคะแนนจะแสดงเป็น “ไม่ระบุประเภท”");
  await press(signup, "เอากลับมา");
  await signup.getByLabel("ประเภทที่ 2", { exact: true }).fill("หญิงทั่วไป");
  await expect(signup).toContainText("ผู้สมัคร 1 คนย้ายมาชื่อใหม่ด้วย");
  await press(page, "บันทึก");
  await says(page, "บันทึกการตั้งค่าแล้ว");
  expect(
    await one("select e.entry_divisions, r.division from public.events e join public.event_registrations r on r.event_id = e.id where r.id = $1", [seeded.registrationId]),
  ).toEqual({ division: "หญิงทั่วไป", entry_divisions: ["ชาย", "หญิงทั่วไป"] });
});

test("staff without a finance role see where the money stands, but not the slip", async ({ page }) => {
  await signIn(page, committee, `/admin/events/${deskId}/entries?entry=${entries.nop.registrationId}`);
  const nop = row(page, "nop");
  await expect(nop).toContainText("มีสลิปรอตรวจ");
  await expect(nop.getByRole("button", { exact: true, name: "อนุมัติสิทธิ์" })).toBeVisible();
  await expect(nop.getByRole("button", { name: "อนุมัติสิทธิ์และยอดเงิน" })).toHaveCount(0);
  await expect(nop).not.toContainText("สลิปค่าสมัคร");
  await expect(nop).not.toContainText("ผู้โอน ทดสอบ");
});

test("the person and the slip are approved in one press, and everybody who matches together", async ({ page }) => {
  await signIn(page, admin, "/admin/events");
  const listed = page.getByRole("listitem").filter({ has: page.getByRole("link", { exact: true, name: DESK }) });
  await expect(listed).toContainText("ทุกคนที่มีลิงก์ ไม่ต้องมีบัญชี");
  await expect(listed).toContainText(/รอตรวจ\s*5\s*ใบ/);
  await expect(listed.getByRole("button", { name: "คัดลอกลิงก์รับสมัคร" })).toBeVisible();
  await lookAt(page, "list");
  await listed.getByRole("link", { exact: true, name: DESK }).click();
  await expect(page.locator('[data-step="review"]')).toContainText("รอตรวจ 5 ใบ");
  await nextStep(page).getByRole("link", { name: "ตรวจใบสมัคร" }).click();
  await expect(page.locator("[data-entry]")).toHaveCount(5);

  await openEntry(page, "nop");
  await expect(row(page, "nop")).toContainText("ผู้โอน ทดสอบ");
  const slip = row(page, "nop").getByAltText(/^สลิปโอนเงิน/);
  await slip.scrollIntoViewIfNeeded();
  await expect(slip).toHaveJSProperty("naturalWidth", 240); // the picture itself, not only its frame
  await press(row(page, "nop"), "อนุมัติสิทธิ์และยอดเงิน");
  await says(page, "อนุมัติสิทธิ์และยอดเงินแล้ว");
  expect(await stateOf("nop")).toEqual({ payment: "approved", review: "approved", status: "paid" });

  // The next one opens by itself. Its slip is short, so nothing at all is approved.
  await expect(toggle(page, "ploy")).toHaveAttribute("aria-expanded", "true");
  await expect(toggle(page, "ploy")).toBeFocused();
  await press(row(page, "ploy"), "อนุมัติสิทธิ์และยอดเงิน");
  await says(page, "ยังไม่ได้อนุมัติ ยอดที่บันทึกไว้ 300 บาท ไม่ตรงกับค่าสมัคร 500 บาท");
  expect(await stateOf("ploy")).toEqual({ payment: "review", review: "waiting", status: "pending_review" });
  await expect(row(page, "ploy").getByRole("link", { name: /ไปหน้าตรวจสลิป/ })).toHaveAttribute("href", new RegExp(`registration=${entries.ploy.registrationId}`));
  await lookAt(page, "entries");

  // Everybody who matches the association's list; slips are still looked at one by one.
  await page.getByRole("button", { name: /^อนุมัติที่ข้อมูลตรงทั้งหมด/ }).click();
  await confirm(page, "อนุมัติ 2 ใบ", "สลิปค่าสมัครยังต้องตรวจทีละใบ");
  await says(page, "อนุมัติสิทธิ์แล้ว 2 ใบ");
  expect(await stateOf("pim")).toEqual({ payment: null, review: "approved", status: "pending_payment" });
  expect(await stateOf("ploy")).toEqual({ payment: "review", review: "approved", status: "payment_review" });
  await expect(view(page, "เหลือตรวจสลิป")).toContainText("1");
  await expect(page.locator("[data-entry]")).toHaveCount(2);
});

test("an entry is sent back, turned down and reopened, and a typo is put right", async ({ browser, page }) => {
  await signIn(page, admin, `/admin/events/${deskId}/entries`);
  const suda = await openEntry(page, "suda");
  await expect(suda).toContainText("รหัสตรง แต่ชื่อไม่ตรง");
  await expect(suda).toContainText("สุดา ฟ้าใส"); // the association's record beside what was typed
  await suda.locator("summary").click();
  await suda.getByRole("button", { name: /^รหัสพนักงานไม่ตรงกับชื่อ/ }).click();
  await press(suda, "ส่งกลับให้แก้ไข");
  await says(page, "ส่งกลับแล้ว");
  expect(await stateOf("suda")).toEqual({ payment: null, review: "returned", status: "pending_review" });

  const entrant = await onPhone(browser);
  await open(entrant.page, `/apply/entry/${entries.suda.token}`);
  await expect(entrant.page.getByText(/รหัสพนักงานไม่ตรงกับชื่อ/).first()).toBeVisible();
  await entrant.context.close();

  // An M for an N, heard on the phone and corrected by staff: now the code is on the list.
  const korn = await openEntry(page, "korn");
  await expect(korn).toContainText("ไม่พบในข้อมูลสมาคม");
  await press(korn, "แก้ไขข้อมูล");
  await korn.locator("#entry-field-employee_code-input").fill("E2E-A-KORN");
  await press(korn, "บันทึกที่แก้");
  await says(page, "บันทึกข้อมูลที่แก้แล้ว");
  await expect(korn).toContainText("เป็นสมาชิกสมาคม");
  await press(korn, "อนุมัติสิทธิ์");
  await says(page, "อนุมัติสิทธิ์แล้ว");
  expect(await stateOf("korn")).toEqual({ payment: null, review: "approved", status: "pending_payment" });
  await expect(page.locator("#entries")).toContainText("ตรวจครบแล้ว ไม่มีใบสมัครรอตรวจ");

  await view(page, "ส่งกลับ").click();
  await openEntry(page, "suda");
  await suda.locator("summary").click();
  await suda.getByLabel("เหตุผลถึงผู้สมัคร").fill("ยังไม่ได้เป็นสมาชิกสมาคมสโมสร");
  await press(suda, "ไม่รับสมัคร");
  await confirm(page, "ไม่รับสมัคร", "เปิดตรวจใหม่ได้ภายหลัง");
  await says(page, "ไม่รับสมัครแล้ว");
  expect(await stateOf("suda")).toEqual({ payment: null, review: "rejected", status: "cancelled" });

  await view(page, "ไม่รับ").click();
  await openEntry(page, "suda");
  await press(suda, "เปิดตรวจใหม่");
  await says(page, "เปิดตรวจใหม่แล้ว");
  expect(await stateOf("suda")).toEqual({ payment: null, review: "waiting", status: "pending_review" });
});

test("somebody who signed up by phone is added, and money goes back to who withdraws after paying", async ({ page }) => {
  await signIn(page, admin, `/admin/events/${deskId}/entries`);
  await press(page, "เพิ่มผู้สมัครเอง");
  const form = page.locator('[data-entry-form="new"]');
  const field = (name: string) => form.locator(`#entry-field-${name}-input`);
  await field("employee_code").fill(people.pim.code);
  await field("first_name").fill("ธิดา");
  await field("last_name").fill("ลำธาร");
  await field("phone").fill("0890001006");
  await field("association_code").fill("71006");
  await form.getByRole("radio", { name: "หญิง" }).check();
  await press(form, "เพิ่มผู้สมัคร");
  await expect(form.locator("#entry-field-employee_code-input-error")).toHaveText("รหัสพนักงานนี้มีใบสมัครแล้ว");
  await expect(field("employee_code")).toBeFocused();
  await expect(field("first_name")).toHaveValue("ธิดา");
  await field("employee_code").fill("E2E-A-TIDA");
  await press(form, "เพิ่มผู้สมัคร");
  await says(page, "เพิ่ม ธิดา ลำธาร แล้ว เลขที่ใบสมัคร");
  await expect(page.locator("[data-entry]").filter({ hasText: "ธิดา ลำธาร" })).toContainText("ยังไม่ส่งสลิป");
  expect(
    await one(
      "select r.status, n.review_status as review from public.event_registrations r join public.event_entries n on n.registration_id = r.id where n.event_id = $1 and n.employee_code = 'E2E-A-TIDA'",
      [deskId],
    ),
  ).toEqual({ review: "approved", status: "pending_payment" });

  await page.getByLabel("ค้นหาผู้สมัคร").fill("089-000-1001");
  await expect(page.locator("[data-entry]")).toHaveCount(1);
  const nop = await openEntry(page, "nop");
  await press(nop, "ยกเลิกใบสมัคร");
  await confirm(page, "ยกเลิกใบสมัคร", "ต้องคืนเงินให้");
  await says(page, "ยกเลิกการสมัครแล้ว");
  expect(await stateOf("nop")).toEqual({ payment: "approved", review: "approved", status: "cancelled" });
  // Straight to this person on the treasurer's page.
  await nop.getByRole("link", { name: "บันทึกการคืนเงิน" }).click();
  await expect(page.locator(`#registration-${entries.nop.registrationId}`).getByText("ต้องคืนเงิน: ใบสมัครถูกยกเลิก")).toBeVisible();
});

test("on the day a phone is enough: search, check in, take it back, see who still owes", async ({ browser }) => {
  const day = await withDb(async (db) => {
    const eventId = await seedEvent(db, clubId, { dateSql: today, fee: 500, name: "วันแข่ง E2E", requireAssociation: true, slug: "e2e-day" });
    const dao = await seedEntry(db, eventId, person("DAO", "ดาว", "ชายเขา", 7));
    const lek = await seedEntry(db, eventId, person("LEK", "เล็ก", "แสงจันทร์", 8));
    const mai = await seedEntry(db, eventId, person("MAI", "ใหม่", "สายหมอก", 9));
    // Checked before the day: ดาว has paid, เล็ก has not. Nobody has looked at ใหม่ and the slip yet.
    await seedPayment(db, clubId, dao.registrationId, { amount: 500, status: "approved" });
    await seedPayment(db, clubId, mai.registrationId, { amount: 500 });
    await db.query("update public.event_entries set review_status = 'approved' where registration_id = any($1::uuid[])", [[dao.registrationId, lek.registrationId]]);
    await db.query("update public.event_registrations set status = case id when $1 then 'paid' else 'pending_payment' end where id = any($2::uuid[])", [
      dao.registrationId,
      [dao.registrationId, lek.registrationId],
    ]);
    return { dao, eventId, mai };
  });
  dayId = day.eventId;
  const here = () => one("select checked_in_at is not null as here from public.event_registrations where id = $1", [day.dao.registrationId]);

  const { context, page } = await onPhone(browser);
  await signIn(page, admin, `/admin/events/${dayId}`);
  const desk = page.locator("#participants");
  const search = desk.getByLabel("ค้นหาผู้สมัคร");
  await search.fill("1007"); // the last digits of the phone number
  await press(desk, "เช็กอิน ดาว ชายเขา");
  await says(page, "ดาว ชายเขา: เช็กอินแล้ว");
  expect(await here()).toEqual({ here: true });
  await press(desk, "ยกเลิกเช็กอิน ดาว ชายเขา");
  await says(page, "ดาว ชายเขา: ยกเลิกเช็กอินแล้ว");
  expect(await here()).toEqual({ here: false });

  // Not checked yet: the way to the entry instead of a check-in button.
  await search.fill("ใหม่");
  await expect(desk.getByRole("link", { exact: true, name: "ตรวจสิทธิ์" })).toHaveAttribute("href", `/admin/events/${dayId}/entries?entry=${day.mai.registrationId}`);
  await expect(desk.getByRole("button", { name: /^เช็กอิน/ })).toHaveCount(0);

  await search.fill("");
  await view(page, "ค้างชำระ").click();
  await expect(desk.locator("[data-person]")).toHaveCount(1);
  await expect(desk.locator("[data-person]")).toContainText("เล็ก แสงจันทร์");
  await view(page, "ทั้งหมด").click();
  await lookAt(page, "checkin");
  await context.close();
});

test("the lists for Excel hold what the desk shows", async ({ page }) => {
  await signIn(page, admin, `/admin/events/${dayId}/entries`);
  const list = async (type: string) => (await page.request.get(`/admin/events/${dayId}/export?type=${type}`)).text();
  const all = await list("entries");
  for (const text of ["เลขที่ใบสมัคร", "เลขสมาชิกสมาคมสโมสร", "ผลตรวจสิทธิ์", "E2E-A-DAO", "E2E-A-LEK", "E2E-A-MAI", "ไม่พบในข้อมูลสมาคม", "ยังไม่ส่งสลิป"]) expect(all).toContain(text);
  const owing = await list("unpaid");
  expect(owing).toContain("E2E-A-LEK");
  expect(owing).not.toContain("E2E-A-DAO");
  expect(owing).not.toContain("E2E-A-MAI");
});

test("a week after the event the personal data of people who are not members can be erased", async ({ page }) => {
  const name = "จบไปแล้ว E2E";
  const { entry, eventId } = await withDb(async (db) => {
    const id = await seedEvent(db, clubId, { name, slug: "e2e-past" });
    const seeded = await seedEntry(db, id, people.pim);
    await db.query(`update public.events set event_date = ${today} - 8, status = 'completed' where id = $1`, [id]);
    return { entry: seeded, eventId: id };
  });
  await signIn(page, admin, `/admin/events/${eventId}/entries`);
  const erase = page.locator("#erase");
  const button = erase.getByRole("button", { exact: true, name: "ลบข้อมูลส่วนตัว 1 คน" });
  await expect(erase).toContainText("ระบบลบให้เองวันที่"); // the test server has the secret of the nightly job
  await expect(button).toBeDisabled();
  await erase.getByLabel(/พิมพ์ชื่อกิจกรรม/).fill(name);
  await button.click();
  await confirm(page, "ลบข้อมูลถาวร", "กู้คืนไม่ได้");
  await says(page, "ลบข้อมูลส่วนตัวแล้ว ผลแข่งและยอดเงินยังอยู่");
  await expect(erase).toHaveCount(0);
  expect(await one("select ref, employee_code, first_name, phone, association_code, erased_at is not null as erased from public.event_entries where registration_id = $1", [entry.registrationId])).toEqual({
    association_code: null,
    employee_code: "-",
    erased: true,
    first_name: "ผู้สมัคร",
    phone: "-",
    ref: entry.ref,
  });
});
