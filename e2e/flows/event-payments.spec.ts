import { randomUUID } from "node:crypto";

import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type pg from "pg";
import QRCode from "qrcode";
import sharp from "sharp";

import { crc16 } from "../../src/lib/promptpay";
import { test } from "../support/browser";
import { enableEventModules, type EntrySeed, seedEntry, seedEvent } from "../support/events";
import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { E2E_CRON_SECRET, localStack } from "../support/local-env";
import { pickTime } from "../support/pickers";

/**
 * The money of a competition, from the slip on a phone to the club's bank statement. An entrant
 * without an account pays while their entry is still being checked; the QR on the slip keeps one
 * transfer from paying for two entries; the treasurer accepts, refuses with a reason, or records
 * that money went back; and a statement file from the bank says which money really came in. The
 * check of the person and the check of the money never undo each other. Local database only.
 */

const person = (code: string, first: string, last: string, no: number, division = "ชาย"): EntrySeed => ({
  associationCode: `7200${no}`,
  code: `E2E-B-${code}`,
  division,
  first,
  last,
  phone: `089000200${no}`,
});

/** Invented people. The first three send their slips here, the others sent theirs yesterday. */
const people = {
  ying: person("YING", "สมหญิง", "ทดสอบโอน", 1, "หญิง"),
  chai: person("CHAI", "สมชาย", "ทดสอบซ้ำ", 2),
  waree: person("WAREE", "วารี", "ทดสอบรอ", 3),
  arun: person("ARUN", "อรุณ", "ทดสอบบัญชี", 4), // time and name are on the statement
  nok: person("NOK", "นกน้อย", "ทดสอบอ้างอิง", 5), // typed the wrong time, but the bank's reference is there
  kong: person("KONG", "ก้อง", "ทดสอบพร้อมกัน", 6), // the same minute as the next one, no names
  pla: person("PLA", "ปลา", "ทดสอบพร้อมกัน", 7),
  mek: person("MEK", "เมฆ", "ทดสอบไม่เข้า", 8), // the money never came
};
type Key = keyof typeof people;

/** Invented references of transfers, the way a bank prints them. */
const transfers = { chai: "2026E2ETRANSFER0002", chaiAgain: "2026E2ETRANSFER0003", nok: "2026E2ETRANSFER0005", ying: "2026E2ETRANSFER0001" };

const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

let clubId = "";
let admin: { email: string; password: string };
let committee: { email: string; id: string; password: string };
let selectionId = "";
const entries = {} as Record<Key, { ref: string; registrationId: string; token: string }>;
/** Payments that came in before the test. */
const payments = {} as Record<Key, { fileId: string; id: string }>;

test.describe.configure({ mode: "serial" });

// ---------- slips ----------

const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, "0")}${value}`;

/** The text of the QR on a slip: kind, sending bank, reference, country, checksum. */
function slipCode(reference: string) {
  const body = `${tlv("00", tlv("00", "000001") + tlv("01", "014") + tlv("02", reference))}${tlv("51", "TH")}9104`;
  return body + crc16(body);
}

/** A picture like the slip of a bank app: coloured paper, lines of text, the small QR at the bottom. Another colour is another file. */
async function slipPicture(reference: string, paper = "#d1fae5") {
  const text = Array.from({ length: 10 }, (_, line) => `<rect x="60" y="${110 + line * 84}" width="${240 + ((line * 7) % 5) * 70}" height="22" rx="6" fill="#334155"/>`).join("");
  const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280"><rect width="720" height="1280" fill="${paper}"/>${text}</svg>`);
  const code = await QRCode.toBuffer(slipCode(reference), { errorCorrectionLevel: "M", margin: 2, width: 200 });
  return sharp(background)
    .composite([{ input: code, left: 480, top: 1020 }])
    .png()
    .toBuffer();
}

/** A slip that came in earlier: the picture in storage, and a payment that waits for the treasurer. */
async function seedSlip(db: pg.Client, key: Key, { amount, reference, time }: { amount: number; reference: string; time: string }) {
  const { registrationId } = entries[key];
  const path = `event/e2e/${randomUUID()}.png`;
  const { apiUrl, secretKey } = localStack();
  const { error } = await createClient(apiUrl, secretKey, { auth: { persistSession: false } })
    .storage.from("payment-proofs")
    .upload(path, await slipPicture(reference), { contentType: "image/png" });
  if (error) throw error;
  const qr = { bank_code: "014", bank_name: "ธนาคารไทยพาณิชย์", checked_at: new Date().toISOString(), payload: slipCode(reference), reference, state: "read" };
  const [saved] = (
    await db.query<{ file_id: string; id: string }>(
      `with slip as (
         insert into public.files (club_id, bucket, object_path, category, mime_type) values ($1, 'payment-proofs', $2, 'event_payment_proof', 'image/png') returning id
       )
       insert into public.payment_records (club_id, event_registration_id, purpose, amount, status, slip_file_id, transferred_at, payer_name, slip_transaction_ref, verification)
       select $1, $3, 'event', $4, 'review', slip.id, $5, $6, $7, $8 from slip returning id, slip_file_id as file_id`,
      [clubId, path, registrationId, amount, `${yesterday}T${time}:00+07:00`, `${people[key].first} ${people[key].last}`, reference, JSON.stringify({ qr })],
    )
  ).rows;
  await db.query("update public.event_registrations set status = 'payment_review' where id = $1 and status = 'pending_payment'", [registrationId]);
  payments[key] = { fileId: saved.file_id, id: saved.id };
}

/** The bank's file for yesterday: a head, Thai dates, money in and out in two columns, a total. */
function statementFile() {
  const [year, month, day] = yesterday.split("-");
  const date = `${day}/${month}/${Number(year) + 543}`;
  const rows = [
    "ธนาคารทดสอบ,,,,,,,",
    "เลขที่บัญชี,111-2-22333-4,,,,,,",
    ",,,,,,,",
    "วันที่,เวลา,รายการ,ถอนเงิน,ฝากเงิน,ยอดคงเหลือ,รายละเอียด,เลขที่อ้างอิง",
    `${date},09:06,รับโอน,,500.00,"10,500.00",นาย อรุณ ทดสอบบ,`,
    `${date},10:40,รับโอน,,500.00,"11,000.00",โอนจากต่างธนาคาร,${transfers.nok}`,
    `${date},11:00,ค่าธรรมเนียม,35.00,,"10,965.00",,`,
    `${date},12:01,รับโอน,,500.00,"11,465.00",พร้อมเพย์,`,
    `${date},12:02,รับโอน,,500.00,"11,965.00",พร้อมเพย์,`,
    `${date},16:20,ดอกเบี้ย,,12.34,"11,977.34",ดอกเบี้ยรับ,`,
    'รวม,,,35.00,"2,012.34",,,',
  ];
  return { buffer: Buffer.from(`\uFEFF${rows.join("\r\n")}\r\n`), mimeType: "text/csv", name: "statement.csv" };
}

// ---------- setup ----------

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    committee = await createLogin("pay-committee");
    await db.query("insert into public.profiles (id, display_name) values ($1, 'กรรมการทดสอบ E2E') on conflict (id) do nothing", [committee.id]);
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'committee')", [clubId, committee.id]);
    await enableEventModules(db, clubId);
    await db.query(
      "insert into public.club_payment_settings (club_id, account_name, bank_name, bank_account_no, promptpay_id) values ($1, 'ชมรมทดสอบ E2E', 'ธนาคารกรุงไทย', '1112223334', '0800000000')",
      [clubId],
    );

    selectionId = await seedEvent(db, clubId, { fee: 600, name: "คัดตัวนักกีฬา E2E", requireAssociation: true, slug: "e2e-pay" });
    const checkedFirstId = await seedEvent(db, clubId, { fee: 700, name: "แข่งประจำปี E2E", requireAssociation: true, slipWithEntry: false, slug: "e2e-pay-later" });
    const charityId = await seedEvent(db, clubId, { fee: 500, name: "ออกรอบการกุศล E2E", slug: "e2e-pay-charity" });
    const eventOf: Record<Key, string> = { arun: charityId, chai: selectionId, kong: charityId, mek: checkedFirstId, nok: charityId, pla: charityId, waree: checkedFirstId, ying: selectionId };
    for (const key of Object.keys(people) as Key[]) entries[key] = await seedEntry(db, eventOf[key], people[key]);
    await seedSlip(db, "arun", { amount: 500, reference: "2026E2ETRANSFER0004", time: "09:05" });
    await seedSlip(db, "nok", { amount: 500, reference: transfers.nok, time: "10:10" });
    await seedSlip(db, "kong", { amount: 500, reference: "2026E2ETRANSFER0006", time: "12:00" });
    await seedSlip(db, "pla", { amount: 500, reference: "2026E2ETRANSFER0007", time: "12:01" });
    await seedSlip(db, "mek", { amount: 700, reference: "2026E2ETRANSFER0008", time: "20:15" });
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

// ---------- helpers ----------

const query = <T extends pg.QueryResultRow>(sql: string, values: unknown[] = []) => withDb(async (db) => (await db.query<T>(sql, values)).rows);

/** An entry and its newest payment as the database has them. */
async function moneyOf(key: Key) {
  const [row] = await query(
    `select r.status as entry, p.status as payment, p.amount::int as amount, p.payer_name as payer, p.slip_transaction_ref as reference
     from public.event_registrations r left join public.payment_records p on p.event_registration_id = r.id
     where r.id = $1 order by p.created_at desc limit 1`,
    [entries[key].registrationId],
  );
  return row;
}

/** What staff decide about the person on the entries page. */
const review = (key: Key, decision: "approve" | "reject", reason: string | null = null) =>
  withDb(async (db) => {
    await db.query("begin");
    await db.query("select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true) from auth.users where email = $1", [admin.email]);
    const [answer] = (await db.query<{ done: string }>("select public.review_event_entry($1, $2, $3) as done", [entries[key].registrationId, decision, reason])).rows;
    expect(answer.done).toBe(decision);
    await db.query("commit");
  });

/** Waits until the page answers: what is typed or pressed before that is lost. */
const open = (page: Page, address: string) => page.goto(address, { waitUntil: "networkidle" });
const press = (scope: Locator | Page, name: string) => scope.getByRole("button", { exact: true, name }).click();
/** What the page answers to the press before. */
const says = (page: Page, text: string) => expect(page.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first()).toBeVisible();

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await press(page, "เข้าสู่ระบบ");
  await expect(page).toHaveURL(/\/admin/);
}

/** The entrant's own page on their phone, where nobody is signed in. */
async function onPhone(browser: Browser, key: Key) {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 812, width: 375 } });
  const page = await context.newPage();
  await open(page, `/apply/entry/${entries[key].token}`);
  return page;
}

/** "ชำระเงิน" on the entrant's page. */
const money = (page: Page) => page.locator("#payment");
const field = (page: Page, name: string) => page.locator(`#entry-field-${name}`);
const rowOf = (page: Page, key: Key) => page.locator(`#registration-${entries[key].registrationId}`);

/** The payments page with one entry opened, the way other pages link to it. */
async function openRow(page: Page, key: Key) {
  await open(page, `/admin/payments?registration=${entries[key].registrationId}`);
  return rowOf(page, key);
}

const chooseFile = (page: Page, file: { buffer: Buffer; mimeType: string; name: string }) => field(page, "slip").locator('input[type="file"][name="slip"]').setInputFiles(file);

/** Chooses a picture and waits until the phone has shrunk it. */
async function attachSlip(page: Page, reference: string, paper?: string) {
  const preview = page.getByAltText("ตัวอย่างไฟล์ที่เลือก");
  const before = (await preview.count()) ? await preview.getAttribute("src") : null;
  await chooseFile(page, { buffer: await slipPicture(reference, paper), mimeType: "image/png", name: "slip.png" });
  await expect(preview).toBeVisible();
  if (before) await expect(preview).not.toHaveAttribute("src", before);
}

/** Nothing sticks out on the narrowest phone; with E2E_SHOTS also a phone and a desktop picture. */
async function look(page: Page, name: string) {
  const before = page.viewportSize();
  await page.setViewportSize({ height: 740, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: sideways scrolling at 360 px`).toBeLessThanOrEqual(0);
  for (const [width, height] of process.env.E2E_SHOTS ? [[375, 812], [1280, 900]] : []) {
    await page.setViewportSize({ height, width });
    await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/payments-${name}-${width}.png` });
  }
  if (before) await page.setViewportSize(before);
}

// ---------- the entrant ----------

test("a slip can come in while the entry is still being checked, and a wrong press loses nothing", async ({ browser }) => {
  const page = await onPhone(browser, "ying");
  await expect(money(page)).toContainText("ชมรมยังไม่ได้รับสลิปของใบสมัครนี้");
  await expect(money(page)).toContainText("ชมรมตรวจสิทธิ์และยอดเงินไปพร้อมกัน");
  await expect(money(page).getByRole("img", { name: "คิวอาร์พร้อมเพย์ ยอด 600 บาท" })).toBeVisible();
  await expect(money(page)).toContainText("111-2-22333-4");
  const payer = field(page, "payerName").getByRole("textbox");
  await expect(payer).toHaveValue("สมหญิง ทดสอบโอน");

  await payer.fill("นายสมบัติ โอนแทน");
  await press(page, "ส่งสลิป");
  await expect(field(page, "slip")).toContainText("แนบสลิปโอนเงินก่อนส่ง");
  await expect(field(page, "transferredTime")).toContainText("เลือกเวลาที่โอน ดูได้จากสลิป");
  await expect(field(page, "slip").locator(":focus")).toHaveCount(1);

  // A PDF is sent as it is, so one that is too big is refused before sending.
  await chooseFile(page, { buffer: Buffer.alloc(4.5 * 1024 * 1024, "%PDF-1.4 "), mimeType: "application/pdf", name: "slip.pdf" });
  await expect(field(page, "slip")).toContainText("ไฟล์ PDF ใหญ่เกิน 4 MB ถ่ายภาพหน้าจอแล้วส่งเป็นรูปแทน");

  await attachSlip(page, transfers.ying);
  await pickTime(page, "เวลาที่โอน", "00:05");
  await look(page, "form");
  await press(page, "ส่งสลิป");
  await expect(money(page)).toContainText("ได้รับสลิปแล้ว เหรัญญิกกำลังตรวจยอดเงิน");
  await expect(money(page)).toContainText("จากบัญชี นายสมบัติ โอนแทน");
  await expect(page.getByRole("button", { name: "ส่งสลิป" })).toHaveCount(0);
  expect(await moneyOf("ying")).toEqual({ amount: 600, entry: "pending_review", payer: "นายสมบัติ โอนแทน", payment: "review", reference: transfers.ying });
  await page.context().close();
});

test("one transfer pays for one entry, also as another picture", async ({ browser }) => {
  const page = await onPhone(browser, "chai");
  await attachSlip(page, transfers.ying, "#fde68a");
  await pickTime(page, "เวลาที่โอน", "00:05");
  await press(page, "ส่งสลิป");
  await expect(field(page, "slip")).toContainText("สลิปนี้แนบกับใบสมัครของรายการนี้แล้ว");
  expect(await moneyOf("chai")).toMatchObject({ entry: "pending_review", payment: null });

  // Only the picture has to change.
  await expect(field(page, "transferredTime").locator('input[name="transferredTime"]')).toHaveValue("00:05");
  await attachSlip(page, transfers.chai, "#fde68a");
  await press(page, "ส่งสลิป");
  await expect(money(page)).toContainText("ได้รับสลิปแล้ว");
  expect(await moneyOf("chai")).toMatchObject({ payer: "สมชาย ทดสอบซ้ำ", payment: "review", reference: transfers.chai });
  await page.context().close();
});

test("a club that checks people first: no transfer before that, and a PDF slip is fine", async ({ browser }) => {
  const page = await onPhone(browser, "waree");
  await expect(money(page)).toContainText("ยังไม่ต้องโอนเงิน");
  await expect(money(page).locator('input[type="file"]')).toHaveCount(0);

  await review("waree", "approve");
  await page.reload({ waitUntil: "networkidle" });
  await expect(money(page)).toContainText("โอนค่าสมัครแล้วแนบสลิป เพื่อยืนยันที่นั่ง");
  await chooseFile(page, { buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"), mimeType: "application/pdf", name: "slip.pdf" });
  await expect(field(page, "slip")).toContainText("slip.pdf");
  await pickTime(page, "เวลาที่โอน", "00:05");
  await press(page, "ส่งสลิป");
  await expect(money(page)).toContainText("ได้รับสลิปแล้ว");
  expect(await moneyOf("waree")).toEqual({ amount: 700, entry: "payment_review", payer: "วารี ทดสอบรอ", payment: "review", reference: null });
  await page.context().close();
});

// ---------- the treasurer ----------

test("the money is accepted first and the person second: the entry ends as paid, and the receipt opens with its own key only", async ({ browser, page }) => {
  await signIn(page, admin);
  await open(page, `/admin/payments?event=${selectionId}`);
  const row = rowOf(page, "ying");
  await expect(row).toContainText(`ใบสมัคร ${entries.ying.ref} · หญิง · 089-000-2001`);
  await look(page, "list");
  await row.locator("summary").first().click();
  await expect(row).toContainText("อ่าน QR บนสลิปได้");
  await expect(row).toContainText(`ธนาคารไทยพาณิชย์ · เลขอ้างอิง ${transfers.ying}`);
  await expect(row).toContainText("การโอนครั้งนี้ยังไม่เคยใช้กับรายการอื่น");
  await expect(row.getByRole("img", { name: "คิวอาร์บนสลิปใบนี้" })).toBeVisible();
  await expect(row).toContainText("สแกนด้วยแอปธนาคารเพื่อดูรายการจริง");
  await expect(row.getByAltText(/^สลิปโอนเงิน/)).toBeVisible();
  await look(page, "slip");
  await press(row, "อนุมัติ 600 บาท");
  await says(page, "สถานะผู้สมัครยังเป็น “รอตรวจสิทธิ์”");
  expect(await moneyOf("ying")).toMatchObject({ entry: "pending_review", payment: "approved" });

  const mine = await onPhone(browser, "ying");
  await expect(money(mine)).toContainText("ชมรมได้รับเงิน 600 บาท แล้ว");
  await expect(money(mine)).toContainText("เหลือการตรวจสิทธิ์ของชมรม");

  // Now the person, on the entries page.
  await open(page, `/admin/events/${selectionId}/entries?entry=${entries.ying.registrationId}`);
  await press(page, "อนุมัติสิทธิ์");
  await says(page, "อนุมัติสิทธิ์แล้ว");
  expect(await moneyOf("ying")).toMatchObject({ entry: "paid", payment: "approved" });

  await mine.getByRole("link", { name: "ดูใบเสร็จ" }).click();
  await expect(mine.getByRole("heading", { level: 1, name: "ใบเสร็จรับเงิน" })).toBeVisible();
  await expect(mine.getByRole("article")).toContainText("สมหญิง ทดสอบโอน");
  await expect(mine.getByRole("article")).toContainText("หกร้อยบาทถ้วน");
  await expect(mine.getByRole("link", { name: "กลับ" })).toHaveAttribute("href", `/apply/entry/${entries.ying.token}`);
  await look(mine, "receipt");
  const { pathname } = new URL(mine.url());
  await mine.goto(`${pathname}?entry=${entries.chai.token}`);
  await expect(mine.getByRole("heading", { name: "ไม่พบหน้านี้" })).toBeVisible();
  await mine.goto(pathname);
  await expect(mine).toHaveURL(/\/login/);
  await mine.context().close();
});

test("a refused slip: the entrant reads why and sends another one", async ({ browser, page }) => {
  await signIn(page, admin);
  const row = await openRow(page, "chai");
  await press(row, "ไม่อนุมัติ");
  await press(row, "ไม่อนุมัติและแจ้งเหตุผล");
  await expect(row.getByRole("alert")).toContainText("เลือกหรือพิมพ์เหตุผลสั้น ๆ");
  await expect(row.locator('input[name="reason"]')).toBeFocused();
  await press(row, "รูปสลิปไม่ชัด อ่านรายละเอียดไม่ได้");
  await press(row, "ไม่อนุมัติและแจ้งเหตุผล");
  await says(page, "บันทึกว่าไม่อนุมัติแล้ว");
  expect(await moneyOf("chai")).toMatchObject({ entry: "pending_review", payment: "rejected" });

  const mine = await onPhone(browser, "chai");
  await expect(money(mine)).toContainText("เหตุผล: รูปสลิปไม่ชัด อ่านรายละเอียดไม่ได้");
  await expect(money(mine)).toContainText("ถ้าโอนเงินแล้ว ไม่ต้องโอนซ้ำ");
  await look(mine, "refused");
  await attachSlip(mine, transfers.chaiAgain, "#e0e7ff");
  await pickTime(mine, "เวลาที่โอน", "00:05");
  await press(mine, "ส่งสลิป");
  await expect(money(mine)).toContainText("ได้รับสลิปแล้ว");
  await mine.context().close();
  // The new slip replaces the refused one: still one payment for one entry.
  expect(await query("select status, slip_transaction_ref as reference from public.payment_records where event_registration_id = $1", [entries.chai.registrationId])).toEqual([
    { reference: transfers.chaiAgain, status: "review" },
  ]);
});

test("turned down after paying: accepting the money does not bring the entry back, and giving it back is recorded", async ({ browser, page }) => {
  await review("chai", "reject", "ไม่ได้เป็นสมาชิกสมาคมสโมสร");
  await signIn(page, admin);
  await open(page, "/admin/payments?stage=refund_due");
  await expect(rowOf(page, "chai")).toBeVisible();
  await expect(rowOf(page, "ying")).toHaveCount(0);

  // The bank shows that it did come in.
  let row = await openRow(page, "chai");
  await expect(row).toContainText("ต้องคืนเงิน: ใบสมัครถูกยกเลิก");
  await look(page, "refund");
  await row.getByText("บันทึกเป็นสถานะอื่น").click();
  await press(row, "ได้รับเงินแล้ว รอคืน");
  await says(page, "สถานะผู้สมัครยังเป็น “ยกเลิก” ต้องคืนเงินให้ผู้สมัคร");
  expect(await moneyOf("chai")).toMatchObject({ entry: "cancelled", payment: "approved" });
  const mine = await onPhone(browser, "chai");
  await expect(money(mine)).toContainText("ชมรมจะคืนเงิน 600 บาท");

  row = await openRow(page, "chai");
  await row.locator('input[name="note"]').fill("โอนคืนบัญชีเดิม");
  await press(row, "บันทึกว่าคืนเงินแล้ว");
  await says(page, "บันทึกว่าคืนเงินแล้ว ผู้สมัครเห็นในหน้าของตัวเอง");
  expect(await moneyOf("chai")).toMatchObject({ entry: "cancelled", payment: "refunded" });
  await mine.reload();
  await expect(money(mine)).toContainText("ชมรมคืนเงิน 600 บาท แล้ว เมื่อวันที่");
  await mine.context().close();
});

// ---------- the bank statement ----------

test("the bank statement: what fits only once is confirmed in one press, the rest is for a person, and all of it can be taken back", async ({ page }) => {
  await signIn(page, admin);
  await open(page, "/admin/payments/statement");
  const file = page.locator('input[name="file"]');
  const pair = (key: Key) => page.locator(`#pair-${payments[key].id}`);
  await file.setInputFiles(statementFile());
  await expect(page.getByRole("heading", { name: "ตรวจก่อนนำเข้า" })).toBeVisible();
  await expect(page.getByText("เงินเข้า 5 รายการ เป็นรายการใหม่ 5 รายการ")).toBeVisible();
  await expect(page.getByRole("cell", { name: transfers.nok })).toBeVisible();
  await look(page, "statement-file");
  await press(page, "นำเข้า 5 รายการ");
  await says(page, "นำเข้าแล้ว มีเงินเข้ารายการใหม่ 5 รายการ");

  await expect(page.getByRole("heading", { name: "ตรงกัน 2 ใบ" })).toBeVisible();
  await expect(pair("arun")).toContainText("เวลาตรงกัน");
  await expect(pair("arun")).toContainText("ชื่อตรงกัน");
  await expect(pair("nok")).toContainText("เลขอ้างอิงตรงกัน");
  await expect(page.getByRole("heading", { name: "มีหลายรายการที่เข้าได้ 2 ใบ" })).toBeVisible();
  await expect(pair("kong").getByRole("button", { name: "ใช่รายการนี้" })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "ไม่พบในรายการเดินบัญชี 1 ใบ" })).toBeVisible();
  await look(page, "statement");

  // The same file once more brings nothing new.
  await file.setInputFiles(statementFile());
  await expect(page.getByRole("button", { name: "นำเข้า (ไม่มีรายการใหม่)" })).toBeVisible();

  await press(page, "ยืนยันที่ตรงกันทั้งหมด (2)");
  await says(page, "ยืนยันแล้ว 2 ใบ");
  for (const key of ["arun", "nok"] as const) expect(await moneyOf(key), key).toMatchObject({ entry: "paid", payment: "approved" });
  for (const key of ["kong", "pla", "mek"] as const) expect(await moneyOf(key), key).toMatchObject({ payment: "review" });

  await pair("kong").getByRole("button", { name: "ใช่รายการนี้" }).first().click();
  await says(page, "ยืนยันแล้ว 1 ใบ");
  expect(await moneyOf("kong")).toMatchObject({ entry: "paid", payment: "approved" });

  // A file that proves a payment stays; a wrong pair can be taken apart.
  await page.getByRole("heading", { name: /^ไฟล์ที่นำเข้า/ }).click();
  await press(page, "ลบไฟล์");
  await press(page.getByRole("dialog"), "ลบไฟล์");
  await says(page, "ลบไม่ได้ เพราะมีเงินเข้าในไฟล์นี้ที่ยืนยันกับสลิปแล้ว");
  await open(page, "/admin/payments/statement");
  await page.getByRole("heading", { name: /^ยืนยันแล้วล่าสุด/ }).click();
  await press(page.getByRole("listitem").filter({ hasText: "อรุณ ทดสอบบัญชี" }), "ยกเลิกการจับคู่");
  await press(page.getByRole("dialog"), "ยกเลิกการจับคู่");
  await says(page, "สลิปที่อนุมัติจากคู่นี้กลับไปรอตรวจ");
  expect(await moneyOf("arun")).toMatchObject({ entry: "payment_review", payment: "review" });

  // The payments page says the same, slip by slip.
  await open(page, "/admin/payments?stage=awaiting_review");
  await expect(rowOf(page, "arun")).toContainText("พบเงินเข้าแล้ว");
  await expect(rowOf(page, "mek")).toContainText("ไม่พบเงินเข้า");
  await expect(page.getByRole("link", { name: "ดูและยืนยันพร้อมกัน" })).toBeVisible();
  expect(await query("select action from public.audit_logs where club_id = $1 and action like 'bank_statement.%' order by created_at", [clubId])).toEqual(
    ["imported", "matched", "matched", "unmatched"].map((name) => ({ action: `bank_statement.${name}` })),
  );
});

test("money that belongs to no slip is forgotten after 90 days, the proof of a payment is kept", async ({ request }) => {
  await query("update public.bank_statement_lines set created_at = now() - interval '91 days' where club_id = $1", [clubId]);
  const answer = await request.get("/api/cron/payments", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect(answer.ok()).toBe(true);
  expect(await query("select matched_payment_id as payment from public.bank_statement_lines where club_id = $1 order by booked_at", [clubId])).toEqual([
    { payment: payments.nok.id },
    { payment: payments.kong.id },
  ]);
});

test("staff without a finance role see who has to pay, but no slip and no bank statement", async ({ page }) => {
  await signIn(page, committee);
  const row = await openRow(page, "pla");
  await expect(page.getByText("บัญชีนี้ดูสลิปและอนุมัติเงินไม่ได้")).toBeVisible();
  await expect(row).toContainText("ปลา ทดสอบพร้อมกัน");
  await expect(row).not.toContainText("ยังไม่มีสลิป");
  await expect(row.getByRole("button", { name: /อนุมัติ/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "รายการเดินบัญชี" })).toHaveCount(0);
  await open(page, "/admin/payments/statement");
  await expect(page.getByText("บัญชีนี้ดูรายการเดินบัญชีไม่ได้")).toBeVisible();
  expect((await page.request.get(`/admin/payments/proof/${payments.pla.fileId}`)).status()).toBe(403);
});
